import { IsIn } from 'class-validator';

export const MENTION_ANSWERS = ['YES', 'NO'] as const;

export class AnswerConditionMentionDto {
  @IsIn(MENTION_ANSWERS)
  answer!: (typeof MENTION_ANSWERS)[number];
}
