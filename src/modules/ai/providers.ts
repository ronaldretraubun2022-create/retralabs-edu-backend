import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

type AiFeature =
  | 'CLEAN_TRANSCRIPT'
  | 'GENERATE_CP'
  | 'GENERATE_TP'
  | 'GENERATE_ATP'
  | 'GENERATE_PROTA'
  | 'GENERATE_PROSEM'
  | 'GENERATE_RPP'
  | 'GENERATE_MODUL'
  | 'GENERATE_KKTP'
  | 'GENERATE_ASSESSMENT'
  | 'IMPROVE_DOCUMENT'
  | 'SUMMARIZE_DOCUMENT'
  | 'GENERATE_REVIEW_SUGGESTIONS'
  | 'NEWS_GENERATION'
  | 'AUDIO_TRANSCRIPTION'
  | 'IMAGE_GENERATION';

export type AiProviderName = 'MOCK' | 'OPENAI_COMPATIBLE';

export type AiProviderInput = {
  feature: AiFeature;
  systemPrompt: string;
  userPrompt: string;
  input: Record<string, unknown>;
  model?: string;
};

export type AiProviderResult = {
  provider: AiProviderName;
  model: string;
  externalRequestId: string;
  output: Record<string, unknown>;
  usageUnits: number;
};

export interface AiProviderClient {
  generateText(input: AiProviderInput): Promise<AiProviderResult>;
  generateStructuredObject<T extends z.ZodTypeAny>(
    input: AiProviderInput,
    schema: T,
  ): Promise<AiProviderResult & { output: z.infer<T> }>;
  healthCheck(): Promise<{ provider: AiProviderName; ok: boolean; model: string }>;
  estimateUsage(input: AiProviderInput): Promise<{ units: number }>;
}

const stableId = (prefix: string, payload: unknown) =>
  `${prefix}_${createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 24)}`;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const educationalOutputSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  content: z.record(z.unknown()),
  suggestions: z.array(z.string()).default([]),
});

const titleByFeature: Record<AiFeature, string> = {
  CLEAN_TRANSCRIPT: 'Transkrip Bersih',
  GENERATE_CP: 'Capaian Pembelajaran',
  GENERATE_TP: 'Tujuan Pembelajaran',
  GENERATE_ATP: 'Alur Tujuan Pembelajaran',
  GENERATE_PROTA: 'Program Tahunan',
  GENERATE_PROSEM: 'Program Semester',
  GENERATE_RPP: 'Rencana Pelaksanaan Pembelajaran',
  GENERATE_MODUL: 'Modul Ajar',
  GENERATE_KKTP: 'Kriteria Ketercapaian Tujuan Pembelajaran',
  GENERATE_ASSESSMENT: 'Asesmen Pembelajaran',
  IMPROVE_DOCUMENT: 'Perbaikan Dokumen',
  SUMMARIZE_DOCUMENT: 'Ringkasan Dokumen',
  GENERATE_REVIEW_SUGGESTIONS: 'Saran Review Dokumen',
  NEWS_GENERATION: 'Draft Berita',
  AUDIO_TRANSCRIPTION: 'Transkrip Audio',
  IMAGE_GENERATION: 'Prompt Gambar',
};

class MockAiProvider implements AiProviderClient {
  async healthCheck() {
    return { provider: 'MOCK' as const, ok: true, model: env.AI_MODEL };
  }

  async estimateUsage(input: AiProviderInput) {
    const serialized = JSON.stringify(input.input);
    const units = Math.max(1, Math.ceil((input.systemPrompt.length + input.userPrompt.length + serialized.length) / 2000));
    return { units };
  }

  async generateText(input: AiProviderInput): Promise<AiProviderResult> {
    const serializedInput = JSON.stringify(input.input);
    if (serializedInput.includes('"mockBehavior":"failure"')) {
      throw new AppError('AI_PROVIDER_FAILED', 'Provider AI gagal memproses request.', 503);
    }
    if (serializedInput.includes('"mockBehavior":"timeout"')) {
      await delay(5);
      throw new AppError('AI_PROVIDER_TIMEOUT', 'Provider AI timeout.', 504);
    }
    const usage = await this.estimateUsage(input);
    return {
      provider: 'MOCK',
      model: input.model ?? env.AI_MODEL,
      externalRequestId: stableId('mock_ai', input),
      output: {
        text: `${titleByFeature[input.feature]}: ${input.userPrompt}`,
      },
      usageUnits: usage.units,
    };
  }

  async generateStructuredObject<T extends z.ZodTypeAny>(
    input: AiProviderInput,
    schema: T,
  ): Promise<AiProviderResult & { output: z.infer<T> }> {
    const serializedInput = JSON.stringify(input.input);
    if (serializedInput.includes('"mockBehavior":"failure"')) {
      throw new AppError('AI_PROVIDER_FAILED', 'Provider AI gagal memproses request.', 503);
    }
    if (serializedInput.includes('"mockBehavior":"timeout"')) {
      await delay(5);
      throw new AppError('AI_PROVIDER_TIMEOUT', 'Provider AI timeout.', 504);
    }
    if (serializedInput.includes('"mockBehavior":"invalid_structured_response"')) {
      return {
        provider: 'MOCK',
        model: input.model ?? env.AI_MODEL,
        externalRequestId: stableId('mock_invalid_ai', input),
        output: { invalid: true } as z.infer<T>,
        usageUnits: 1,
      };
    }

    const usage = await this.estimateUsage(input);
    const output = {
      title: String(input.input.title ?? titleByFeature[input.feature]),
      summary: `Output ${titleByFeature[input.feature]} dibuat untuk tenant aktif.`,
      content: {
        feature: input.feature,
        generatedAt: new Date().toISOString(),
        input: input.input,
      },
      suggestions:
        input.feature === 'GENERATE_REVIEW_SUGGESTIONS'
          ? ['Periksa konsistensi fase.', 'Pastikan tujuan pembelajaran terukur.']
          : [],
    };
    const parsed = schema.parse(output);
    return {
      provider: 'MOCK',
      model: input.model ?? env.AI_MODEL,
      externalRequestId: stableId('mock_structured_ai', input),
      output: parsed,
      usageUnits: usage.units,
    };
  }
}

class OpenAiCompatibleProvider implements AiProviderClient {
  async healthCheck() {
    return {
      provider: 'OPENAI_COMPATIBLE' as const,
      ok: Boolean(env.AI_PROVIDER_BASE_URL && env.AI_PROVIDER_API_KEY),
      model: env.AI_MODEL,
    };
  }

  async estimateUsage(input: AiProviderInput) {
    const serialized = JSON.stringify(input.input);
    return {
      units: Math.max(1, Math.ceil((input.systemPrompt.length + input.userPrompt.length + serialized.length) / 2000)),
    };
  }

  private unavailable(): never {
    throw new AppError(
      'AI_PROVIDER_UNAVAILABLE',
      'Provider OPENAI_COMPATIBLE belum diaktifkan untuk environment ini.',
      503,
    );
  }

  async generateText(): Promise<AiProviderResult> {
    return this.unavailable();
  }

  async generateStructuredObject<T extends z.ZodTypeAny>(): Promise<
    AiProviderResult & { output: z.infer<T> }
  > {
    return this.unavailable();
  }
}

export const aiProvider: AiProviderClient =
  env.AI_PROVIDER === 'openai_compatible'
    ? new OpenAiCompatibleProvider()
    : new MockAiProvider();

export const mockImageOutput = (prompt: string, aspectRatio = '16:9') => ({
  title: 'Prompt Gambar Edu',
  summary: 'Prompt gambar edukasi berhasil dibuat.',
  content: {
    prompt: [
      prompt,
      'cinematic ultra realistic education documentation',
      'professional classroom lighting, accurate anatomy, high detail',
      `aspect ratio ${aspectRatio}`,
    ].join(', '),
    imageRef: `mock://${randomUUID()}`,
  },
  suggestions: [],
});
