import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../common/errors/app-error.js';

export const registerErrorHandler = (app: FastifyInstance) => {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request tidak valid.',
          details: error.issues,
        },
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
      });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply.status(409).send({
          success: false,
          error: {
            code: 'CONFLICT',
            message: 'Data unik sudah digunakan.',
            details: [error.meta],
          },
        });
      }
      if (error.code === 'P2003') {
        return reply.status(400).send({
          success: false,
          error: {
            code: 'FOREIGN_KEY_ERROR',
            message: 'Relasi data tidak valid.',
            details: [error.meta],
          },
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
        details: env.NODE_ENV === 'production' ? [] : [message],
      },
    });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint tidak ditemukan.',
        details: [],
      },
    }),
  );
};
