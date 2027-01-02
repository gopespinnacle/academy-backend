
const mongoose = require("mongoose");

const feeAdjustmentSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        studentId: {
            type: String,
            required: true
        },

        studentName: {
            type: String,
            required: true
        },

        month: {
            type: Number,
            required: true,
            min: 1,
            max: 12
        },

        year: {
            type: Number,
            required: true
        },

        adjustmentType: {
            type: String,
            enum: ["Credit", "AdditionalCharge"],
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 0.01
        },

        reason: {
            type: String,
            required: true,
            trim: true
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        status: {
            type: String,
            enum: ["Active", "Cancelled"],
            default: "Active"
        }
    },
    { timestamps: true }
);

feeAdjustmentSchema.index({
    student: 1,
    year: 1,
    month: 1,
    status: 1
});

module.exports = mongoose.model(
    "FeeAdjustment",
    feeAdjustmentSchema
);
