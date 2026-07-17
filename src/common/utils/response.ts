export const success = <T>(data: T) => ({
  success: true,
  data,
});

export const paginated = <T>(data: T[], page: number, limit: number, total: number) => ({
  success: true,
  data,
  meta: {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  },
});
