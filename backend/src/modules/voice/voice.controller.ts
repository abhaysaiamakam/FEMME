import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, Res, UploadedFile, UseGuards, UseInterceptors, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from './audio.js';
import { toSpeakable } from './speakable.js';
import { AnswerStreamService } from '../ai-assistant/answer-stream.js';
import { VoiceTurnService } from './voice-turn.service.js';
import { VoiceService } from './voice.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

export class SpeakableDto {
  @IsString() @MinLength(1) @MaxLength(4000) text!: string;
}

/** Voice for a woman (S1): a recording becomes a transcript she checks; an answer becomes words a phone can read aloud. Her own account only. */
@Controller('ai/voice')
@UseGuards(JwtAuthGuard)
export class VoiceController {
  constructor(
    private readonly voice: VoiceService,
    private readonly turns: VoiceTurnService,
    private readonly streams: AnswerStreamService,
  ) {}

  /** Whether a speech engine is connected, so that the app never lets her speak into nothing. Says nothing about her. */
  @Get('status')
  @Header('Cache-Control', 'private, no-store')
  status() {
    return { available: this.voice.available, maxSeconds: MAX_AUDIO_SECONDS };
  }

  /** Multipart field `file`. The recording is held in memory, checked, converted in a private temporary folder and deleted; nothing is stored. */
  @Post('transcriptions')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0, parts: 2 } }))
  async transcribe(@Req() req: AuthenticatedRequest, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('A recording is needed in the field "file".');
    return this.voice.transcribe(req.user.userId, file.buffer);
  }

  /** An answer as plain words for the phone to read aloud. */
  @Post('speakable')
  @HttpCode(200)
  speakable(@Body() dto: SpeakableDto) {
    return toSpeakable(dto.text);
  }

  /**
   * One spoken turn of a conversation (S1b): multipart `file` (the recording) and `clientMessageId`. Answered as Server-Sent Events:
   * `transcript`, then `repeat` (say it again), `confirm` (check the numbers heard) or the answer a sentence at a time and `done`.
   */
  @Post('conversations/:id/turns')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 1, parts: 3 } }))
  async turn(@Req() req: AuthenticatedRequest, @Param('id') id: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: { clientMessageId?: string }, @Res() res: Response) {
    if (!file) throw new BadRequestException('A recording is needed in the field "file".');
    const session = this.streams.open(req, res);
    await this.turns.turn(req.user.userId, id, String(body?.clientMessageId ?? ''), file.buffer, session);
  }
}
