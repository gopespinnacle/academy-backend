const mongoose = require("mongoose");

const correctionVersionSchema = new mongoose.Schema({
    marksObtained: { type: Number, required: true, min: 0 },
    maxMarks: { type: Number, required: true, min: 1 },
    remarks: { type: String, default: "", maxlength: 5000 },
    correctionMode: { type: String, enum: ["online", "offline"], required: true },
    // Online PDF annotation data. The frontend can render these over the submitted PDF.
    annotations: { type: [mongoose.Schema.Types.Mixed], default: [] },
    correctedFile: {
        key: String,
        originalName: String,
        mimeType: String,
        size: Number
    },
    correctedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    returnedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const assessmentCorrectionSchema = new mongoose.Schema({
    assessment: { type: mongoose.Schema.Types.ObjectId, ref: "WeeklyAssessment", required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    versions: { type: [correctionVersionSchema], default: [] },
    studentViewedAt: { type: Date, default: null }
}, { timestamps: true });

assessmentCorrectionSchema.index({ assessment: 1, student: 1 }, { unique: true });

module.exports = mongoose.models.AssessmentCorrection || mongoose.model("AssessmentCorrection", assessmentCorrectionSchema);
