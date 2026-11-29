import type { PipelineStage } from 'mongoose';

export const confirmedSandboxPayment: PipelineStage.Match['$match'] = {
  status: 'paid',
  currency: 'VND',
  sessionId: /^CN-[a-f\d]{24}$/,
  $expr: {
    $and: [
      { $eq: [{ $type: '$courseId' }, 'objectId'] },
      { $eq: [{ $type: '$tutorId' }, 'objectId'] },
      { $isNumber: '$platformFeeVnd' },
      { $isNumber: '$tutorRevenueVnd' },
    ],
  },
};
