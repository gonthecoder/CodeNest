import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  GeminiInvalidResponseException,
  GeminiUnavailableException,
} from '../../common/exceptions';
import { GenerateDto } from '../dto/assessment.dto';

const generatedItemsSchema = z.array(
  z.object({
    stem: z.string().min(8).max(1200),
    options: z.array(z.string().min(1).max(300)).length(4),
    answerIndex: z.number().int().min(0).max(3),
    explanation: z.string().min(4).max(1600),
  }),
);

@Injectable()
export class QuestionGenerationService {
  private readonly logger = new Logger('AssessmentService');

  async generate(dto: GenerateDto) {
    if (!process.env.GEMINI_API_KEY) {
      this.logger.warn(
        'ai.generation.unavailable reason=missing_configuration',
      );
      throw new GeminiUnavailableException();
    }
    const schema = {
      type: 'array',
      minItems: dto.count,
      maxItems: dto.count,
      items: {
        type: 'object',
        properties: {
          stem: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
            minItems: 4,
            maxItems: 4,
          },
          answerIndex: { type: 'integer', minimum: 0, maximum: 3 },
          explanation: { type: 'string' },
        },
        required: ['stem', 'options', 'answerIndex', 'explanation'],
      },
    };
    const prompt = `Create exactly ${dto.count} formative programming multiple-choice questions. Topic tag: ${dto.tagId}. Learning outcome: ${dto.learningOutcome}. Difficulty: ${dto.difficulty}. Each item must have one unambiguous correct answer, four distinct plausible options, and a concise explanation. Return only JSON matching the provided schema. Do not include personal data.`;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-2.0-flash')}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.warn('ai.generation.failed reason=network_or_timeout');
      throw new GeminiUnavailableException(error);
    }
    if (!response.ok) {
      this.logger.warn(`ai.generation.failed status=${response.status}`);
      throw new GeminiUnavailableException();
    }
    const payload = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('') || '';
    let generated: z.infer<typeof generatedItemsSchema>;
    try {
      generated = generatedItemsSchema.parse(JSON.parse(text));
    } catch (error) {
      this.logger.warn('ai.generation.invalid_payload');
      throw new GeminiInvalidResponseException(error);
    }
    if (generated.length !== dto.count)
      throw new GeminiInvalidResponseException();
    const distinct = generated.every(
      (item) =>
        item.options.every((option) => option.trim().length > 0) &&
        new Set(item.options.map((option) => option.trim().toLowerCase()))
          .size === 4 &&
        item.options[item.answerIndex],
    );
    if (!distinct) throw new GeminiInvalidResponseException();
    return generated;
  }
}
