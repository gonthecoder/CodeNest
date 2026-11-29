import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AttemptDto } from './dto/attempt.dto';
import { QuestionEditDto } from './dto/question.dto';

describe('assessment DTO validation', () => {
  it('validates every submitted quiz answer', async () => {
    const dto = plainToInstance(AttemptDto, {
      answers: [{ questionId: 'not-an-id', answerIndex: 4 }],
    });
    const errors = await validate(dto);
    expect(JSON.stringify(errors)).toContain('questionId');
    expect(JSON.stringify(errors)).toContain('answerIndex');
  });

  it('rejects options that are not exactly four bounded strings', async () => {
    const dto = plainToInstance(QuestionEditDto, {
      learningOutcome: 'Understand loops',
      difficulty: 'beginner',
      stem: 'Which loop is appropriate here?',
      options: ['one', 'two', 'three'],
      answerIndex: 0,
      explanation: 'The first option is correct.',
    });
    expect(await validate(dto)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property: 'options' }),
      ]),
    );
  });
});
