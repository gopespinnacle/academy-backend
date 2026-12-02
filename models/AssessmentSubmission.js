const mongoose = require("mongoose");

const uploadedFileSchema = new mongoose.Schema({
    key: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, default: 0 }
}, { _id: false });

const attemptSchema = new mongoose.Schema({
    files: { type: [uploadedFileSchema], default: [] },
    submittedAt: { type: Date, default: Date.now },
    isLate: { type: Boolean, default: false }
}, { _id: false });

const assessmentSubmissionSchema = new mongoose.Schema({
    assessment: { type: mongoose.Schema.Types.ObjectId, ref: "WeeklyAssessment", required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    files: { type: [uploadedFileSchema], default: [] },
    submittedAt: { type: Date, default: Date.now },
    isLate: { type: Boolean, default: false },
    status: { type: String, enum: ["Submitted", "Under Correction", "Corrected", "Viewed"], default: "Submitted" },
    attempts: { type: [attemptSchema], default: [] }
}, { timestamps: true });

assessmentSubmissionSchema.index({ assessment: 1, student: 1 }, { unique: true });

module.exports = mongoose.models.AssessmentSubmission || mongoose.model("AssessmentSubmission", assessmentSubmissionSchema);
