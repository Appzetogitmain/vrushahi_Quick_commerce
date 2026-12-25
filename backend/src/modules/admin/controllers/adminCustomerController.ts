// @ts-nocheck
import { getStatsOfCustomer, orderTotalStages, paidOrderStages } from "../../../services/orderStatsService";
import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import Customer from "../../../models/Customer";
import Order from "../../../models/Order";

/**
 * Get all customers with filters
 */
const CUSTOMER_SORT_FIELDS: Record<string, string> = {
  id: "_id",
  name: "name",
  email: "email",
  phone: "phone",
  registrationDate: "registrationDate",
  status: "status",
  totalOrders: "totalOrders",
  totalSpent: "totalSpent",
};

export const getAllCustomers = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      status,
      search,
      dateFrom,
      dateTo,
      sortBy = "registrationDate",
      sortOrder = "desc",
    } = req.query;

    const query: any = { status: { $ne: "Deleted" } };

    if (status) query.status = status;
    // Whole days in India, both included (YYYY-MM-DD)
    const isDay = (value: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));
    if (isDay(dateFrom) || isDay(dateTo)) {
      query.registrationDate = {
        ...(isDay(dateFrom) && { $gte: new Date(`${dateFrom}T00:00:00.000+05:30`) }),
        ...(isDay(dateTo) && { $lte: new Date(`${dateTo}T23:59:59.999+05:30`) }),
      };
    }
    if (search) {
      query.$or = [
        { name: { $regex: search as string, $options: "i" } },
        { email: { $regex: search as string, $options: "i" } },
        { phone: { $regex: search as string, $options: "i" } },
        { refCode: { $regex: search as string, $options: "i" } },
      ];
    }

    const pageNumber = Math.max(1, parseInt(page as string) || 1);
    const pageSize = Math.max(1, parseInt(limit as string) || 10);
    const sortField = CUSTOMER_SORT_FIELDS[sortBy as string] || "registrationDate";
    const direction = sortOrder === "asc" ? 1 : -1;
    // _id keeps equal values in the same order on every page
    const pageStages: any[] = [
      { $sort: { [sortField]: direction, ...(sortField !== "_id" && { _id: direction }) } },
      { $skip: (pageNumber - 1) * pageSize },
      { $limit: pageSize },
    ];
    // Order totals come from the orders, not from the customer
    const statsStages: any[] = [
      {
        $lookup: {
          from: Order.collection.name,
          localField: "_id",
          foreignField: "customer",
          pipeline: [...paidOrderStages(), ...orderTotalStages(null)],
          as: "orderStats",
        },
      },
      {
        $set: {
          totalOrders: { $ifNull: [{ $first: "$orderStats.totalOrders" }, 0] },
          totalSpent: { $ifNull: [{ $first: "$orderStats.totalSpent" }, 0] },
        },
      },
      { $unset: "orderStats" },
    ];
    const sortsByStats = sortField === "totalOrders" || sortField === "totalSpent";

    const [customers, total] = await Promise.all([
      Customer.aggregate([
        { $match: query },
        // Work out the totals of every customer only when sorting by them
        ...(sortsByStats ? [...statsStages, ...pageStages] : [...pageStages, ...statsStages]),
      ]).collation({ locale: "en", strength: 2 }), // sort names without regard to upper or lower case
      Customer.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      message: "Customers fetched successfully",
      data: customers,
      pagination: {
        page: pageNumber,
        limit: pageSize,
        total,
        pages: Math.ceil(total / pageSize),
      },
    });
  }
);

/**
 * Get customer by ID
 */
export const getCustomerById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const customer = await Customer.findById(id);

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer fetched successfully",
      data: { ...customer.toObject(), ...(await getStatsOfCustomer(customer._id)) },
    });
  }
);

/**
 * Update customer status
 */
export const updateCustomerStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status } = req.body;

    if (!["Active", "Inactive"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Active or Inactive",
      });
    }

    const customer = await Customer.findByIdAndUpdate(
      id,
      { status },
      { new: true, runValidators: true }
    );

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer status updated successfully",
      data: customer,
    });
  }
);

/**
 * Get customer orders
 */
export const getCustomerOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { page = 1, limit = 10, status } = req.query;

    const query: any = { customer: id, isParent: { $ne: true } }; // one entry per store, like the other order lists
    if (status) query.status = status;

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [orders, total] = await Promise.all([
      Order.find(query)
        .populate("items")
        .populate("deliveryBoy", "name mobile")
        .sort({ orderDate: -1 })
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      message: "Customer orders fetched successfully",
      data: orders,
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

