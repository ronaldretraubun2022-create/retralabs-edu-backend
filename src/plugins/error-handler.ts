import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../common/errors/app-error.js';

export const registerErrorHandler = (app: FastifyInstance) => {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request tidak valid.',
          details: error.issues,
        },
        requestId: request.id,
      });
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
        requestId: request.id,
      });
    }

    if ((error as any).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.status(413).send({
        success: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'Ukuran request melebihi batas.',
          details: [],
        },
        requestId: request.id,
      });
    }

    if ((error as any).statusCode === 429) {
      return reply.status(429).send({
        success: false,
        error: {
          code: 'LICENSE_RATE_LIMITED',
          message: 'Terlalu banyak request lisensi. Coba lagi nanti.',
          details: {},
        },
        requestId: request.id,
      });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply.status(409).send({
          success: false,
          error: {
            code: 'DUPLICATE_RESOURCE',
            message: 'Data unik sudah digunakan.',
            details: {},
          },
          requestId: request.id,
        });
      }
      if (error.code === 'P2003') {
        return reply.status(400).send({
          success: false,
          error: {
            code: 'FOREIGN_KEY_ERROR',
            message: 'Relasi data tidak valid.',
            details: {},
          },
          requestId: request.id,
        });
      }
    }

    const message = error instanceof Error ? error.message : 'Unknown error';
    app.log.error(error);
    return reply.status(500).send({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Terjadi kesalahan pada server.',
        details: env.NODE_ENV === 'production' ? {} : { message },
      },
      requestId: request.id,
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      success: false,
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: 'Endpoint tidak ditemukan.',
        details: {},
      },
      requestId: request.id,
    }),
  );
};
