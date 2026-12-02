const mongoose = require("mongoose");

const fileSchema = new mongoose.Schema({
    key: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, default: 0 }
}, { _id: false });

const weeklyAssessmentSchema = new mongoose.Schema({
    teacher: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    assistantTeacher: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "TeacherStudentSchedule", required: true, index: true },
    className: { type: String, required: true, trim: true },
    activityType: { type: String, enum: ["subject", "language", "eca"], required: true },
    subject: { type: String, required: true, trim: true },
    day: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    instructions: { type: String, default: "", maxlength: 3000 },
    maxMarks: { type: Number, required: true, min: 1 },
    assessmentDate: { type: Date, required: true },
    deadline: { type: Date, required: true },
    questionPaper: { type: fileSchema, required: true },
    recipientStudentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }],
    status: { type: String, enum: ["Published", "Closed"], default: "Published", index: true },
    publishedAt: { type: Date, default: Date.now }
}, { timestamps: true });

weeklyAssessmentSchema.index({ recipientStudentIds: 1, status: 1 });
weeklyAssessmentSchema.index({ teacher: 1, createdAt: -1 });

module.exports = mongoose.models.WeeklyAssessment || mongoose.model("WeeklyAssessment", weeklyAssessmentSchema);
