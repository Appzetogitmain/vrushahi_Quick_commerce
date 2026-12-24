
import { Schema, model, Document, isValidObjectId } from "mongoose";

export interface ITax extends Document {
    name: string;
    percentage: number;
    status: "Active" | "Inactive";
    createdAt: Date;
    updatedAt: Date;
}

const taxSchema = new Schema<ITax>(
    {
        name: {
            type: String,
            required: [true, "Tax name is required"],
            trim: true,
            unique: true,
        },
        percentage: {
            type: Number,
            required: [true, "Tax percentage is required"],
            min: [0, "Tax percentage cannot be negative"],
            max: [100, "Tax percentage cannot exceed 100"],
        },
        status: {
            type: String,
            enum: ["Active", "Inactive"],
            default: "Active",
        },
    },
    {
        timestamps: true,
    }
);

// Index for faster queries
taxSchema.index({ status: 1 });


// Products keep their tax id as text. A few may hold something else ("" or "GST 5%"),
// which must mean "no tax" instead of failing the whole cart, page or order.
taxSchema.pre("find", function () {
    const ids = this.getFilter()._id?.$in;
    if (Array.isArray(ids)) {
        this.where({ _id: { $in: ids.filter((id) => isValidObjectId(id)) } });
    }
});

const Tax = model<ITax>("Tax", taxSchema);

export default Tax;
