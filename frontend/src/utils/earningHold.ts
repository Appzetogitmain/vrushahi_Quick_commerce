export interface EarningHold {
  reason: 'DELIVERY' | 'RIDER_CASH' | 'RETURN_REQUEST' | 'RETURN_PERIOD';
  returnPeriodEndsAt: string | null;
}

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

/** Why a seller's earning is not in the wallet balance yet, for the seller and the admin */
export function getHoldText({ reason, returnPeriodEndsAt }: EarningHold): string {
  const ended = !!returnPeriodEndsAt && new Date(returnPeriodEndsAt).getTime() <= Date.now();
  switch (reason) {
    case 'DELIVERY':
      return 'On hold until the order is delivered and its return period ends';
    case 'RIDER_CASH':
      return "Waiting for the rider to pay the customer's cash to admin" +
        (returnPeriodEndsAt && !ended ? `, then on hold until the return period ends on ${formatDateTime(returnPeriodEndsAt)}` : '');
    case 'RETURN_REQUEST':
      return 'On hold because a return request is open for this item';
    case 'RETURN_PERIOD':
      if (!returnPeriodEndsAt) return 'On hold until the return period ends';
      return ended
        ? 'Return period is over. The money will be added to the wallet balance shortly'
        : `On hold for the return period. Available on ${formatDateTime(returnPeriodEndsAt)}`;
  }
}

/** Parts of the total on hold, for a summary */
export const HOLD_LABELS: Record<EarningHold['reason'], string> = {
  RETURN_PERIOD: 'Return period',
  RIDER_CASH: "Rider's cash not paid to admin yet",
  RETURN_REQUEST: 'Return request open',
  DELIVERY: 'Not delivered yet',
};

/** Short status of one order's earning */
export const HOLD_BADGES: Record<EarningHold['reason'], string> = {
  RETURN_PERIOD: 'On hold: return period',
  RIDER_CASH: "Pending: rider's cash",
  RETURN_REQUEST: 'On hold: return request',
  DELIVERY: 'Pending: not delivered',
};
