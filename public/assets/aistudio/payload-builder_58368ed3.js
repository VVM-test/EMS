/**
 * Combines parsed questions.txt and answers.txt into a sanitized test payload.
 */

import { computeTestId } from './test-id.js';
import { parseQuestions } from './questions-parser.js';
import { parseAnswers } from './answers-parser.js';

export function buildTestPayload(questionsText, answersText, webhookUrl = '') {
  const parsedQ = parseQuestions(questionsText);
  const parsedA = parseAnswers(answersText);

  const timeLimitMinutes = parsedQ.timeLimitMinutes || parsedA.timeLimitMinutes || 30;
  const testId = computeTestId(
    parsedQ.title,
    parsedQ.questions.length,
    `${timeLimitMinutes}|${JSON.stringify(parsedQ.questions)}`
  );

  const missingAnswers = parsedQ.questions
    .filter((q) => !parsedA.answerKey[q.number])
    .map((q) => `Q${q.number}`);

  if (missingAnswers.length > 0) {
    throw new Error(`Missing answer key entries for: ${missingAnswers.join(', ')}`);
  }

  return {
    testId,
    title: parsedQ.title,
    timeLimitMinutes,
    strategy: parsedA.strategy,
    questions: parsedQ.questions,
    answerKey: parsedA.answerKey,
    webhookUrl: String(webhookUrl || '').trim()
  };
}
