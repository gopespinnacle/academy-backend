const mongoose = require("mongoose");
const User = require("../models/User");
const ChiefDirectorTask = require("../models/ChiefDirectorTask");
const { indiaDateKey, indiaDeadline } = require("../services/chiefDirectorTaskGenerator");

const historyEntry = (req, action, note = "") => ({
    action, note, by: req.user._id, role: req.user.role, at: new Date()
});

exports.getMyTasks = async (req, res) => {
    try {
        const tasks = await ChiefDirectorTask.find({
    assignee: req.user._id,
    workDate: { $gte: "2027-01-04" }
})
            .sort({ deadlineAt: 1, createdAt: -1 }).lean();
        const today = indiaDateKey();
        return res.json({
            success: true,
            today,
            deadline: indiaDeadline(today),
            tasks
        });
    } catch (err) {
        console.error("CHIEF DIRECTOR GET TASKS:", err);
        return res.status(500).json({ success: false, message: "Unable to load tasks." });
    }
};

exports.updateTaskProgress = async (req, res) => {
    try {
        const { note = "" } = req.body;
        if (note.length > 3000) return res.status(400).json({ success: false, message: "Progress note is too long." });

        const task = await ChiefDirectorTask.findOne({ _id: req.params.id, assignee: req.user._id });
        if (!task) return res.status(404).json({ success: false, message: "Task not found." });
        if (["Completed", "Submitted for Review"].includes(task.status)) {
            return res.status(400).json({ success: false, message: "This task cannot be edited in its current status." });
        }
        task.status = "In Progress";
        task.progressNote = String(note).trim();
        task.history.push(historyEntry(req, "Progress updated", task.progressNote));
        await task.save();
        return res.json({ success: true, task });
    } catch (err) {
        console.error("CHIEF DIRECTOR UPDATE TASK:", err);
        return res.status(500).json({ success: false, message: "Unable to update task." });
    }
};

exports.submitTask = async (req, res) => {
    try {
        const { submissionNote, evidence = [] } = req.body;
        if (!String(submissionNote || "").trim()) {
            return res.status(400).json({ success: false, message: "Add a completion note before submitting." });
        }
        if (!Array.isArray(evidence) || evidence.length > 20) {
            return res.status(400).json({ success: false, message: "Evidence must be a list of up to 20 items." });
        }
        const cleanEvidence = evidence.map(item => ({
            label: String(item.label || "").trim().slice(0, 120),
            url: String(item.url || "").trim().slice(0, 1000),
            note: String(item.note || "").trim().slice(0, 1000)
        }));
        const task = await ChiefDirectorTask.findOne({ _id: req.params.id, assignee: req.user._id });
        if (!task) return res.status(404).json({ success: false, message: "Task not found." });
        if (task.status === "Completed") return res.status(400).json({ success: false, message: "Task is already approved and completed." });

        task.submissionNote = String(submissionNote).trim().slice(0, 5000);
        task.evidence = cleanEvidence;
        task.status = "Submitted for Review";
        task.history.push(historyEntry(req, "Submitted for Founder review", task.submissionNote));
        await task.save();
        return res.json({ success: true, message: "Task submitted for Founder review.", task });
    } catch (err) {
        console.error("CHIEF DIRECTOR SUBMIT TASK:", err);
        return res.status(500).json({ success: false, message: "Unable to submit task." });
    }
};

exports.founderCreateTask = async (req, res) => {
    try {
        const director = await User.findOne({ role: "chief_director" }).select("_id");
        if (!director) return res.status(404).json({ success: false, message: "Chief Director account not found." });

        const required = ["title", "category", "objective", "target"];
        for (const field of required) {
            if (!String(req.body[field] || "").trim()) {
                return res.status(400).json({ success: false, message: `${field} is required.` });
            }
        }
        const dateKey = req.body.workDate || indiaDateKey();
        const deadlineAt = req.body.deadlineAt ? new Date(req.body.deadlineAt) : indiaDeadline(dateKey);
        if (Number.isNaN(deadlineAt.getTime())) return res.status(400).json({ success: false, message: "Invalid deadline." });

        const task = await ChiefDirectorTask.create({
            title: String(req.body.title).trim(),
            category: req.body.category,
            priority: req.body.priority || "Medium",
            objective: String(req.body.objective).trim(),
            whyItMatters: req.body.whyItMatters || "",
            instructions: Array.isArray(req.body.instructions) ? req.body.instructions : [],
            sources: Array.isArray(req.body.sources) ? req.body.sources : [],
            searchTerms: Array.isArray(req.body.searchTerms) ? req.body.searchTerms : [],
            communicationTemplate: req.body.communicationTemplate || "",
            target: String(req.body.target).trim(),
            deliverables: Array.isArray(req.body.deliverables) ? req.body.deliverables : [],
            evidenceRequired: Array.isArray(req.body.evidenceRequired) ? req.body.evidenceRequired : [],
            completionCriteria: Array.isArray(req.body.completionCriteria) ? req.body.completionCriteria : [],
            mistakesToAvoid: Array.isArray(req.body.mistakesToAvoid) ? req.body.mistakesToAvoid : [],
            assignee: director._id,
            createdBy: req.user._id,
            source: "founder",
            templateKey: null,
            workDate: dateKey,
            deadlineAt,
            history: [historyEntry(req, "Founder assigned task")]
        });
        return res.status(201).json({ success: true, task });
    } catch (err) {
        console.error("FOUNDER CREATE DIRECTOR TASK:", err);
        return res.status(500).json({ success: false, message: "Unable to create task." });
    }
};

exports.founderGetTasks = async (req, res) => {
    try {
        const filter = {};
        if (req.query.workDate) filter.workDate = req.query.workDate;
        if (req.query.status) filter.status = req.query.status;
        const tasks = await ChiefDirectorTask.find(filter)
            .populate("assignee", "name email role")
            .populate("createdBy", "name email role")
            .populate("reviewedBy", "name email")
            .sort({ workDate: -1, deadlineAt: 1 }).lean();
        return res.json({ success: true, tasks });
    } catch (err) {
        console.error("FOUNDER GET DIRECTOR TASKS:", err);
        return res.status(500).json({ success: false, message: "Unable to load task records." });
    }
};

exports.founderReviewTask = async (req, res) => {
    try {
        const { decision, reviewNote = "" } = req.body;
        if (!["approve", "return"].includes(decision)) {
            return res.status(400).json({ success: false, message: "Decision must be approve or return." });
        }
        const task = await ChiefDirectorTask.findById(req.params.id);
        if (!task) return res.status(404).json({ success: false, message: "Task not found." });
        if (task.status !== "Submitted for Review") {
            return res.status(400).json({ success: false, message: "Only submitted tasks can be reviewed." });
        }
        task.status = decision === "approve" ? "Completed" : "Returned for Correction";
        task.reviewNote = String(reviewNote).trim().slice(0, 3000);
        task.reviewedBy = req.user._id;
        task.reviewedAt = new Date();
        task.history.push(historyEntry(req, decision === "approve" ? "Founder approved task" : "Founder returned task", task.reviewNote));
        await task.save();
        return res.json({ success: true, task });
    } catch (err) {
        console.error("FOUNDER REVIEW DIRECTOR TASK:", err);
        return res.status(500).json({ success: false, message: "Unable to review task." });
    }
};

exports.founderExtendTask = async (req, res) => {
    try {
        const { extensionUntil, reason } = req.body;
        const until = new Date(extensionUntil);
        if (!extensionUntil || Number.isNaN(until.getTime()) || !String(reason || "").trim()) {
            return res.status(400).json({ success: false, message: "A valid extension deadline and reason are required." });
        }
        const task = await ChiefDirectorTask.findById(req.params.id);
        if (!task) return res.status(404).json({ success: false, message: "Task not found." });
        if (until <= task.deadlineAt) return res.status(400).json({ success: false, message: "Extension must be later than the current deadline." });
        task.extensionUntil = until;
        task.deadlineAt = until;
        if (task.status === "Overdue") task.status = "Pending";
        task.history.push(historyEntry(req, "Founder approved deadline extension", String(reason).trim()));
        await task.save();
        return res.json({ success: true, task });
    } catch (err) {
        console.error("FOUNDER EXTEND DIRECTOR TASK:", err);
        return res.status(500).json({ success: false, message: "Unable to extend task." });
    }
};
