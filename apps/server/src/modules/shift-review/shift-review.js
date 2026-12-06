const unavailableReview = Object.freeze({
  status: 'UNAVAILABLE',
  message: 'AIの振り返りを生成できませんでした。勤務実績は記録済みです。',
});

function createLocalShiftFeedback({ durationSeconds, completedDeliveries, pointsEarned }) {
  const minutes = Math.floor(durationSeconds / 60);
  const duration = minutes < 1 ? '1分未満' : minutes < 60 ? `${minutes}分`
    : `${Math.floor(minutes / 60)}時間${minutes % 60}分`;
  const achievement = completedDeliveries === 0
    ? '配達がない勤務でも、開始から退勤までの操作を確認する機会になりました。'
    : '完了した配達の実績が記録されています。履歴で加点の内訳を確認すると、今回の取り組みを整理できます。';
  const nextStep = durationSeconds >= 7200
    ? '次回も無理のないペースを大切にし、長い勤務のあとは休憩を取りましょう。'
    : '次回はオファーの内容と受取・配達の順序を確認し、落ち着いて操作を進めましょう。';
  return `今回の勤務、お疲れさまでした。稼働時間は${duration}、完了した配達は${completedDeliveries}件、獲得ポイントは${pointsEarned}ポイントでした。${achievement}${nextStep}数字の大小だけで判断せず、今回の流れを次の学びにつなげてください。気になった操作を一つ振り返ると、次の勤務で意識する点が明確になります。`;
}

const disabledReview = Object.freeze({
  status: 'DISABLED',
  message: '無料プランの確認・設定が済むまでAIは使いません。「無料の振り返り」をご利用ください。',
});
const geminiModel = 'gemini-3.5-flash-lite';

async function geminiHttpFailure(response) {
  const result = { reason: 'provider_http_error', httpStatus: response.status };
  if (response.status !== 400) return result;
  const { error } = (await response.json().catch(() => null)) || {};
  const reasons = Array.isArray(error?.details) ? error.details : [];
  const locationUnsupported = reasons.some((detail) => detail?.reason === 'LOCATION_UNSUPPORTED')
    || error?.message === 'User location is not supported for the API use.';
  if (locationUnsupported) return { ...result, reason: 'location_unsupported' };
  if (error?.status === 'FAILED_PRECONDITION') return { ...result, reason: 'failed_precondition' };
  if (error?.status === 'INVALID_ARGUMENT') return { ...result, reason: 'invalid_argument' };
  return result;
}

function createShiftFeedback({
  apiKey = process.env.GEMINI_API_KEY,
  freeTierConfirmed = process.env.GEMINI_FREE_TIER_CONFIRMED === 'true',
  fetchImpl = fetch,
  timeoutMilliseconds = 15_000,
  onFailure = (failure) => console.warn(JSON.stringify({ event: 'gemini_review_failed', ...failure })),
} = {}) {
  const key = apiKey?.trim();
  // This is an operator confirmation, not a billing-status API check. Never enable
  // it until this key's project has been verified to have no billing account.
  const configured = Boolean(key) && freeTierConfirmed === true;
  function unavailable(failure) {
    onFailure(failure);
    return { ...unavailableReview };
  }
  return {
    configured,
    disabledReview,
    async generate(summary) {
      if (!configured) return { ...disabledReview };
      const signal = AbortSignal.timeout(timeoutMilliseconds);
      try {
        const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`, {
          method: 'POST',
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: 'あなたは学習用配達アプリの振り返りアシスタントです。提示された勤務実績だけをもとに、日本語180〜220文字程度の短いフィードバックをプレーンテキストで返してください。努力をねぎらい、実績に触れ、次回に向けた具体的で無理のない提案を1つ添えてください。配達0件でも否定しないでください。速度競争や危険運転を勧めず、実績から分からない天候、走行距離、運転の安全性、他人との比較を捏造しないでください。見出しやMarkdownは不要です。' }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify({
              durationMinutes: Math.round(summary.durationSeconds / 60),
              completedDeliveries: summary.completedDeliveries,
              pointsEarned: summary.pointsEarned,
            }) }] }],
            generationConfig: {
              candidateCount: 1,
              maxOutputTokens: 600,
              thinkingConfig: { thinkingLevel: 'MINIMAL' },
            },
          }),
        });
        if (!response.ok) return unavailable(await geminiHttpFailure(response));
        const data = await response.json();
        const candidate = data.candidates?.[0];
        if (data.promptFeedback?.blockReason || candidate?.finishReason !== 'STOP') {
          return unavailable({ reason: 'incomplete_output' });
        }
        const text = (candidate.content?.parts || [])
          .filter((part) => !part.thought && typeof part.text === 'string')
          .map((part) => part.text).join('\n').replace(/\s+/gu, ' ').trim();
        // Never return provider diagnostics or an accidentally echoed credential.
        if (!text || text.includes(key)) return unavailable({ reason: 'unusable_output' });
        const characters = Array.from(text);
        const feedback = characters.length > 240 ? `${characters.slice(0, 239).join('')}…` : text;
        return { status: 'AVAILABLE', feedback };
      } catch {
        // Log only fixed diagnostic codes, never exceptions, request data or provider text.
        return unavailable({ reason: signal.aborted ? 'timeout' : 'request_failed' });
      }
    },
  };
}

module.exports = { createShiftFeedback, createLocalShiftFeedback, unavailableReview };
