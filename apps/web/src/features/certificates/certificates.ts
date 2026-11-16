export type CourseCertificate = {
  id: string;
  certificateCode: string;
  learnerNameSnapshot: string;
  courseTitleSnapshot: string;
  issuerSnapshot: { name: string; tutorName?: string };
  completionBasis: { totalLessons: number; completedLessons: number };
  completedAt: string;
  issuedAt: string;
};

export const certificateQueryKey = (ownerId: string) =>
  ['certificates', ownerId] as const;

export const certificateListQueryKey = (ownerId: string) =>
  [...certificateQueryKey(ownerId), 'list'] as const;
