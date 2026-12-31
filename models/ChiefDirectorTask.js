const mongoose = require("mongoose");

const evidenceSchema = new mongoose.Schema({
    label: { type: String, trim: true, maxlength: 120 },
    url: { type: String, trim: true, maxlength: 1000 },
    note: { type: String, trim: true, maxlength: 1000 }
}, { _id: false });

const historySchema = new mongoose.Schema({
    action: { type: String, required: true },
    note: { type: String, default: "" },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    role: { type: String, required: true },
    at: { type: Date, default: Date.now }
}, { _id: false });

const chiefDirectorTaskSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    category: {
        type: String,
        enum: ["Marketing", "Social Media", "Video Marketing", "Lead Generation",
            "Group-Class Development", "Teacher Recruitment Marketing", "Market Research",
            "Reporting", "Founder Assigned"],
        required: true
    },
    priority: { type: String, enum: ["Low", "Medium", "High", "Critical"], default: "Medium" },
    objective: { type: String, required: true },
    whyItMatters: { type: String, default: "" },
    instructions: [{ type: String, trim: true }],
    sources: [{ type: String, trim: true }],
    searchTerms: [{ type: String, trim: true }],
    communicationTemplate: { type: String, default: "" },
    target: { type: String, required: true },
    deliverables: [{ type: String, trim: true }],
    evidenceRequired: [{ type: String, trim: true }],
    completionCriteria: [{ type: String, trim: true }],
    mistakesToAvoid: [{ type: String, trim: true }],
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    source: { type: String, enum: ["system", "founder"], default: "system" },
    templateKey: { type: String, default: null },
    workDate: { type: String, required: true }, // YYYY-MM-DD in Asia/Kolkata
    deadlineAt: { type: Date, required: true },
    extensionUntil: { type: Date, default: null },
    status: {
        type: String,
        enum: ["Not Started", "In Progress", "Submitted for Review", "Completed",
            "Returned for Correction", "Pending", "Overdue"],
        default: "Not Started"
    },
    progressNote: { type: String, default: "" },
    submissionNote: { type: String, default: "" },
    evidence: [evidenceSchema],
    reviewNote: { type: String, default: "" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    history: [historySchema]
}, { timestamps: true });

chiefDirectorTaskSchema.index(
    { assignee: 1, workDate: 1, templateKey: 1 },
    { unique: true, partialFilterExpression: { templateKey: { $type: "string" } } }
);
chiefDirectorTaskSchema.index({ assignee: 1, status: 1, deadlineAt: 1 });

module.exports = mongoose.models.ChiefDirectorTask ||
    mongoose.model("ChiefDirectorTask", chiefDirectorTaskSchema);
