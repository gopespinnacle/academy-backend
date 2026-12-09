
const mongoose = require("mongoose");

const AdmissionEnquirySchema = new mongoose.Schema({

    studentName: {
        type: String,
        trim: true
    },

    parentName: {
        type: String,
        trim: true
    },

    grade: {
        type: String,
        trim: true
    },

    mobile: {
        type: String,
        trim: true
    },

    courses: {
        type: [String],
        default: []
    },

    // Enquiry approval workflow
    status: {
        type: String,
        enum: ["Pending", "Approved", "Rejected"],
        default: "Pending"
    },

    admissionAccount: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AdmissionAccount",
        default: null
    },

    approvedAt: {
        type: Date,
        default: null
    }

}, {
    timestamps: true
});

module.exports = mongoose.model(
    "AdmissionEnquiry",
    AdmissionEnquirySchema
);
