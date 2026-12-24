import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import { getIndiaDay, getRiderEarnings } from "../../../services/riderEarningsService";

/**
 * Get Earnings History
 */
export const getEarningsHistory = asyncHandler(async (req: Request, res: Response) => {
    const { days } = await getRiderEarnings(req.user!.userId);

    const today = getIndiaDay();
    const formattedEarnings = days.slice(0, 30).map(({ day, amount, deliveries }) => {
        const daysAgo = Math.round((Date.parse(today) - Date.parse(day)) / (24 * 60 * 60 * 1000));
        let date = day;
        if (daysAgo === 0) date = "Today";
        else if (daysAgo === 1) date = "Yesterday";
        else if (daysAgo <= 7) date = `${daysAgo} days ago`;
        return { date, rawDate: day, amount, deliveries };
    });

    return res.status(200).json({
        success: true,
        data: formattedEarnings
    });
});
