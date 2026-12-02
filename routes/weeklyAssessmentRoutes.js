const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");
const TeacherStudentSchedule = require("../models/TeacherStudentSchedule");
const WeeklyAssessment = require("../models/WeeklyAssessment");
const AssessmentSubmission = require("../models/AssessmentSubmission");
const AssessmentCorrection = require("../models/AssessmentCorrection");
const { uploadFile, deleteFile, getFileUrl } = require("../config/s3");

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 10 },
    fileFilter: (req, file, cb) => {
        const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
        if (!allowed.includes(file.mimetype)) {
            return cb(new Error("Only PDF, JPG, PNG or WEBP files are allowed."));
        }
        cb(null, true);
    }
});

const idOf = user => String(user?._id || user?.id || "");
const isValidId = value => mongoose.Types.ObjectId.isValid(value);
const same = (a, b) => String(a) === String(b);
const normal = value => String(value || "").trim().toLocaleLowerCase();

function activityValues(assignment, type) {
    if (type === "subject") return assignment.subjects || [];
    if (type === "language") return assignment.languages || [];
    if (type === "eca") return assignment.eca || [];
    return [];
}

function scheduleActivities(schedule) {
    const result = { subject: new Set(), language: new Set(), eca: new Set() };
    (schedule.assignments || []).forEach(a => {
        (a.subjects || []).forEach(v => result.subject.add(String(v).trim()));
        (a.languages || []).forEach(v => result.language.add(String(v).trim()));
        (a.eca || []).forEach(v => result.eca.add(String(v).trim()));
    });
    return {
        subjects: [...result.subject].filter(Boolean),
        languages: [...result.language].filter(Boolean),
        eca: [...result.eca].filter(Boolean)
    };
}

async function getManagedAssessment(assessmentId, userId) {
    if (!isValidId(assessmentId)) return null;
    const assessment = await WeeklyAssessment.findById(assessmentId);
    if (!assessment) return null;
    const schedule = await TeacherStudentSchedule.findById(assessment.schedule).select("teacher assistantTeacher");
    if (!schedule) return null;
    const allowed = same(assessment.createdBy, userId) || same(schedule.teacher, userId) || same(schedule.assistantTeacher, userId);
    return allowed ? assessment : null;
}

function studentIsRecipient(assessment, studentId) {
    return (assessment.recipientStudentIds || []).some(id => same(id, studentId));
}

async function signFile(key, downloadName, disposition = "inline") {
    const safeName = String(downloadName || "document").replace(/[\r\n"\\]/g, "_");
    return getFileUrl(key, 300, `${disposition}; filename="${safeName}"`);
}

// TEACHER: schedules and their mapped students/activities.
router.get("/teacher/schedules", protect, authorize("teacher"), async (req, res) => {
    try {
        const teacherId = idOf(req.user);
        const schedules = await TeacherStudentSchedule.find({
            $or: [{ teacher: teacherId }, { assistantTeacher: teacherId }]
        })
            .populate("teacher", "name")
            .populate("assistantTeacher", "name")
            .populate("assignments.student", "name studentId grade role")
            .sort({ day: 1, startTime: 1 })
            .lean();

        const data = schedules.map(schedule => ({
            _id: schedule._id,
            className: schedule.className,
            day: schedule.day,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            teacher: schedule.teacher,
            assistantTeacher: schedule.assistantTeacher,
            activities: scheduleActivities(schedule),
            students: (schedule.assignments || [])
                .filter(a => a.student && a.student.role === "student")
                .map(a => ({
                    _id: a.student._id,
                    name: a.student.name,
                    studentId: a.student.studentId,
                    grade: a.student.grade,
                    subjects: a.subjects || [],
                    languages: a.languages || [],
                    eca: a.eca || []
                }))
        }));

        res.json({ success: true, schedules: data });
    } catch (error) {
        console.error("WEEKLY ASSESSMENT SCHEDULES ERROR:", error);
        res.status(500).json({ success: false, message: "Unable to load your mapped schedules." });
    }
});

// TEACHER: publish a question paper to only the mapped students taking that activity.
router.post("/teacher/assessments", protect, authorize("teacher"), upload.single("questionPaper"), async (req, res) => {
    let uploadedKey = null;
    try {
        const teacherId = idOf(req.user);
        const { scheduleId, activityType, subject, title, instructions, maxMarks, assessmentDate, deadline } = req.body;

        if (!isValidId(scheduleId) || !["subject", "language", "eca"].includes(activityType)) {
            return res.status(400).json({ success: false, message: "Choose a valid scheduled class and activity type." });
        }
        if (!req.file || req.file.mimetype !== "application/pdf") {
            return res.status(400).json({ success: false, message: "Please upload the question paper as a PDF." });
        }
        if (!title || !String(title).trim() || !subject || !String(subject).trim()) {
            return res.status(400).json({ success: false, message: "Assessment title and subject are required." });
        }
        const marks = Number(maxMarks);
        const date = new Date(assessmentDate);
        const due = new Date(deadline);
        if (!Number.isFinite(marks) || marks < 1 || !Number.isFinite(date.getTime()) || !Number.isFinite(due.getTime()) || due < date) {
            return res.status(400).json({ success: false, message: "Enter valid maximum marks, assessment date and deadline." });
        }

        const schedule = await TeacherStudentSchedule.findOne({
            _id: scheduleId,
            $or: [{ teacher: teacherId }, { assistantTeacher: teacherId }]
        }).populate("assignments.student", "role");
        if (!schedule) {
            return res.status(403).json({ success: false, message: "This scheduled class is not assigned to your teacher account." });
        }

        const requestedActivity = normal(subject);
        const recipients = (schedule.assignments || [])
            .filter(a => a.student && a.student.role === "student")
            .filter(a => activityValues(a, activityType).some(v => normal(v) === requestedActivity))
            .map(a => a.student._id);
        const uniqueRecipients = [...new Map(recipients.map(id => [String(id), id])).values()];
        if (!uniqueRecipients.length) {
            return res.status(400).json({ success: false, message: "No students are mapped to this activity in the selected schedule." });
        }

        const stored = await uploadFile(req.file, `GPA/WeeklyAssessments/${schedule._id}/Questions`);
        uploadedKey = stored.Key;

        const assessment = await WeeklyAssessment.create({
            teacher: schedule.teacher,
            createdBy: teacherId,
            assistantTeacher: schedule.assistantTeacher || null,
            schedule: schedule._id,
            className: schedule.className,
            activityType,
            subject: String(subject).trim(),
            day: schedule.day,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            title: String(title).trim(),
            instructions: String(instructions || "").trim(),
            maxMarks: marks,
            assessmentDate: date,
            deadline: due,
            questionPaper: {
                key: stored.Key,
                originalName: req.file.originalname,
                mimeType: req.file.mimetype,
                size: req.file.size
            },
            recipientStudentIds: uniqueRecipients,
            status: "Published",
            publishedAt: new Date()
        });

        res.status(201).json({
            success: true,
            message: "Weekly assessment published successfully.",
            assessment: {
                _id: assessment._id,
                title: assessment.title,
                className: assessment.className,
                subject: assessment.subject,
                recipientCount: uniqueRecipients.length,
                status: assessment.status
            }
        });
    } catch (error) {
        if (uploadedKey) {
            try { await deleteFile(uploadedKey); } catch (cleanupError) { console.error("S3 cleanup error:", cleanupError); }
        }
        console.error("CREATE WEEKLY ASSESSMENT ERROR:", error);
        res.status(500).json({ success: false, message: error.message || "Unable to publish assessment." });
    }
});

// TEACHER: list assessments created by or assigned to the teacher's mapped schedules.
router.get("/teacher/assessments", protect, authorize("teacher"), async (req, res) => {
    try {
        const teacherId = idOf(req.user);
        const schedules = await TeacherStudentSchedule.find({
            $or: [{ teacher: teacherId }, { assistantTeacher: teacherId }]
        }).select("_id").lean();
        const scheduleIds = schedules.map(s => s._id);
        const assessments = await WeeklyAssessment.find({ schedule: { $in: scheduleIds } })
            .sort({ createdAt: -1 }).lean();
        const ids = assessments.map(a => a._id);
        const submissions = await AssessmentSubmission.aggregate([
            { $match: { assessment: { $in: ids } } },
            { $group: { _id: "$assessment", submitted: { $sum: 1 }, late: { $sum: { $cond: ["$isLate", 1, 0] } } } }
        ]);
        const submissionMap = new Map(submissions.map(s => [String(s._id), s]));
        res.json({ success: true, assessments: assessments.map(a => ({
            ...a,
            recipientCount: a.recipientStudentIds.length,
            submittedCount: submissionMap.get(String(a._id))?.submitted || 0,
            lateCount: submissionMap.get(String(a._id))?.late || 0
        })) });
    } catch (error) {
        console.error("TEACHER WEEKLY ASSESSMENTS ERROR:", error);
        res.status(500).json({ success: false, message: "Unable to load assessments." });
    }
});

// TEACHER: list students and submission status for one assessment.
router.get("/teacher/assessments/:assessmentId/submissions", protect, authorize("teacher"), async (req, res) => {
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });

        const students = await require("../models/User").find({ _id: { $in: assessment.recipientStudentIds } }).select("name studentId grade").lean();
        const submissions = await AssessmentSubmission.find({ assessment: assessment._id }).lean();
        const corrections = await AssessmentCorrection.find({ assessment: assessment._id }).lean();
        const subMap = new Map(submissions.map(s => [String(s.student), s]));
        const correctionMap = new Map(corrections.map(c => [String(c.student), c]));

        res.json({ success: true, assessment: {
            _id: assessment._id, title: assessment.title, maxMarks: assessment.maxMarks,
            className: assessment.className, subject: assessment.subject, deadline: assessment.deadline
        }, students: students.map(student => {
            const submission = subMap.get(String(student._id));
            const correction = correctionMap.get(String(student._id));
            const latest = correction?.versions?.[correction.versions.length - 1];
            return {
                ...student,
                submission: submission ? {
                    _id: submission._id, status: submission.status, submittedAt: submission.submittedAt,
                    isLate: submission.isLate, files: submission.files.map(f => ({ originalName: f.originalName, mimeType: f.mimeType, size: f.size }))
                } : null,
                correction: latest ? { marksObtained: latest.marksObtained, maxMarks: latest.maxMarks, remarks: latest.remarks, returnedAt: latest.returnedAt, correctionMode: latest.correctionMode } : null
            };
        }) });
    } catch (error) {
        console.error("WEEKLY ASSESSMENT SUBMISSIONS ERROR:", error);
        res.status(500).json({ success: false, message: "Unable to load student submissions." });
    }
});

// TEACHER: secure question paper URL.
router.get("/teacher/assessments/:assessmentId/question-url", protect, authorize("teacher"), async (req, res) => {
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });
        res.json({ success: true, url: await signFile(assessment.questionPaper.key, assessment.questionPaper.originalName, "inline") });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to generate question paper link." });
    }
});

// TEACHER: secure answer sheet URL.
router.get("/teacher/assessments/:assessmentId/submissions/:studentId/files/:fileIndex", protect, authorize("teacher"), async (req, res) => {
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });
        const submission = await AssessmentSubmission.findOne({ assessment: assessment._id, student: req.params.studentId });
        if (!submission) return res.status(404).json({ success: false, message: "Student submission not found." });
        const file = submission.files[Number(req.params.fileIndex)];
        if (!file) return res.status(404).json({ success: false, message: "Answer file not found." });
        res.json({ success: true, url: await signFile(file.key, file.originalName, "attachment") });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to generate answer sheet link." });
    }
});

// STUDENT: assessments assigned to this student's mapped schedule snapshot.
router.get("/student/assessments", protect, authorize("student"), async (req, res) => {
    try {
        const studentId = idOf(req.user);
        const assessments = await WeeklyAssessment.find({ recipientStudentIds: studentId, status: "Published" })
            .populate("teacher", "name")
            .sort({ assessmentDate: -1, createdAt: -1 }).lean();
        const ids = assessments.map(a => a._id);
        const submissions = await AssessmentSubmission.find({ assessment: { $in: ids }, student: studentId }).lean();
        const corrections = await AssessmentCorrection.find({ assessment: { $in: ids }, student: studentId }).lean();
        const subMap = new Map(submissions.map(s => [String(s.assessment), s]));
        const correctionMap = new Map(corrections.map(c => [String(c.assessment), c]));
        res.json({ success: true, assessments: assessments.map(a => {
            const submission = subMap.get(String(a._id));
            const correction = correctionMap.get(String(a._id));
            const latest = correction?.versions?.[correction.versions.length - 1];
            return {
                _id: a._id, title: a.title, className: a.className, subject: a.subject,
                activityType: a.activityType, teacherName: a.teacher?.name || "Teacher",
                assessmentDate: a.assessmentDate, deadline: a.deadline, maxMarks: a.maxMarks,
                instructions: a.instructions, status: latest ? (correction.studentViewedAt ? "Viewed" : "Corrected") : (submission?.status || "Pending"),
                submittedAt: submission?.submittedAt || null, isLate: submission?.isLate || false,
                marksObtained: latest?.marksObtained ?? null, remarks: latest?.remarks || ""
            };
        }) });
    } catch (error) {
        console.error("STUDENT WEEKLY ASSESSMENTS ERROR:", error);
        res.status(500).json({ success: false, message: "Unable to load your assessments." });
    }
});

// STUDENT: view assigned question paper through short-lived S3 URL.
router.get("/student/assessments/:assessmentId/question-url", protect, authorize("student"), async (req, res) => {
    try {
        const assessment = await WeeklyAssessment.findOne({ _id: req.params.assessmentId, recipientStudentIds: idOf(req.user), status: "Published" });
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or not assigned to you." });
        res.json({ success: true, url: await signFile(assessment.questionPaper.key, assessment.questionPaper.originalName, "inline") });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to open question paper." });
    }
});

// STUDENT: submit scanned answer pages (one PDF or multiple images/PDFs).
router.post("/student/assessments/:assessmentId/submit", protect, authorize("student"), upload.array("answerFiles", 10), async (req, res) => {
    const uploadedKeys = [];
    try {
        const studentId = idOf(req.user);
        const assessment = await WeeklyAssessment.findOne({ _id: req.params.assessmentId, recipientStudentIds: studentId, status: "Published" });
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or not assigned to you." });
        if (!req.files || !req.files.length) return res.status(400).json({ success: false, message: "Please upload at least one answer sheet." });

        const existing = await AssessmentSubmission.findOne({ assessment: assessment._id, student: studentId });
        if (existing) return res.status(409).json({ success: false, message: "Your answer sheet has already been submitted. Please contact your teacher if a correction is needed." });

        const now = new Date();
        const files = [];
        for (const file of req.files) {
            const stored = await uploadFile(file, `GPA/WeeklyAssessments/${assessment._id}/Submissions/${studentId}`);
            uploadedKeys.push(stored.Key);
            files.push({ key: stored.Key, originalName: file.originalname, mimeType: file.mimetype, size: file.size });
        }

        const submission = await AssessmentSubmission.create({
            assessment: assessment._id,
            student: studentId,
            files,
            submittedAt: now,
            isLate: now > new Date(assessment.deadline),
            status: "Submitted",
            attempts: [{ files, submittedAt: now, isLate: now > new Date(assessment.deadline) }]
        });
        res.status(201).json({ success: true, message: "Answer sheet submitted successfully.", submission: { _id: submission._id, submittedAt: submission.submittedAt, isLate: submission.isLate, status: submission.status } });
    } catch (error) {
        for (const key of uploadedKeys) {
            try { await deleteFile(key); } catch (cleanupError) { console.error("S3 cleanup error:", cleanupError); }
        }
        console.error("STUDENT ANSWER SUBMISSION ERROR:", error);
        res.status(500).json({ success: false, message: error.message || "Unable to submit answer sheet." });
    }
});

// STUDENT: own submitted answer file URL.
router.get("/student/assessments/:assessmentId/submission/files/:fileIndex", protect, authorize("student"), async (req, res) => {
    try {
        const assessment = await WeeklyAssessment.findOne({ _id: req.params.assessmentId, recipientStudentIds: idOf(req.user) });
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found." });
        const submission = await AssessmentSubmission.findOne({ assessment: assessment._id, student: idOf(req.user) });
        const file = submission?.files?.[Number(req.params.fileIndex)];
        if (!file) return res.status(404).json({ success: false, message: "Submitted file not found." });
        res.json({ success: true, url: await signFile(file.key, file.originalName, "inline") });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to open submitted answer sheet." });
    }
});

// TEACHER: mark a submission as being corrected.
router.put("/teacher/assessments/:assessmentId/submissions/:studentId/start-correction", protect, authorize("teacher"), async (req, res) => {
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });
        const submission = await AssessmentSubmission.findOne({ assessment: assessment._id, student: req.params.studentId });
        if (!submission) return res.status(404).json({ success: false, message: "Submission not found." });
        if (submission.status === "Corrected" || submission.status === "Viewed") return res.status(400).json({ success: false, message: "This submission has already been returned." });
        submission.status = "Under Correction";
        await submission.save();
        res.json({ success: true, message: "Submission marked as under correction." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to update submission status." });
    }
});

// TEACHER: save online annotations or upload an offline corrected PDF, then return marks and feedback.
router.post("/teacher/assessments/:assessmentId/submissions/:studentId/correction", protect, authorize("teacher"), upload.single("correctedFile"), async (req, res) => {
    let uploadedKey = null;
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });
        const submission = await AssessmentSubmission.findOne({ assessment: assessment._id, student: req.params.studentId });
        if (!submission) return res.status(404).json({ success: false, message: "Student has not submitted this assessment." });

        const marks = Number(req.body.marksObtained);
        if (!Number.isFinite(marks) || marks < 0 || marks > assessment.maxMarks) {
            return res.status(400).json({ success: false, message: `Marks must be between 0 and ${assessment.maxMarks}.` });
        }
        const correctionMode = req.body.correctionMode === "online" ? "online" : "offline";
        let annotations = [];
        if (req.body.annotations) {
            try { annotations = JSON.parse(req.body.annotations); }
            catch (_) { return res.status(400).json({ success: false, message: "Annotations must be valid JSON." }); }
            if (!Array.isArray(annotations)) return res.status(400).json({ success: false, message: "Annotations must be an array." });
        }
        if (req.file && req.file.mimetype !== "application/pdf") {
            return res.status(400).json({ success: false, message: "Corrected file must be a PDF." });
        }
        if (correctionMode === "offline" && !req.file) {
            return res.status(400).json({ success: false, message: "Upload the corrected PDF for offline correction." });
        }
        if (correctionMode === "online" && !annotations.length && !req.file) {
            return res.status(400).json({ success: false, message: "Provide online annotations or upload the annotated PDF." });
        }

        let correctedFile;
        if (req.file) {
            const stored = await uploadFile(req.file, `GPA/WeeklyAssessments/${assessment._id}/Corrections/${req.params.studentId}`);
            uploadedKey = stored.Key;
            correctedFile = { key: stored.Key, originalName: req.file.originalname, mimeType: req.file.mimetype, size: req.file.size };
        }

        const correction = await AssessmentCorrection.findOneAndUpdate(
            { assessment: assessment._id, student: req.params.studentId },
            { $setOnInsert: { assessment: assessment._id, student: req.params.studentId }, $push: { versions: {
                marksObtained: marks,
                maxMarks: assessment.maxMarks,
                remarks: String(req.body.remarks || "").trim(),
                correctionMode,
                annotations,
                ...(correctedFile ? { correctedFile } : {}),
                correctedBy: idOf(req.user),
                returnedAt: new Date()
            } }, $set: { studentViewedAt: null } },
            { new: true, upsert: true, runValidators: true }
        );
        submission.status = "Corrected";
        await submission.save();
        res.json({ success: true, message: "Corrected assessment returned to the student.", correction: correction.versions[correction.versions.length - 1] });
    } catch (error) {
        if (uploadedKey) {
            try { await deleteFile(uploadedKey); } catch (cleanupError) { console.error("S3 cleanup error:", cleanupError); }
        }
        console.error("SAVE ASSESSMENT CORRECTION ERROR:", error);
        res.status(500).json({ success: false, message: error.message || "Unable to save correction." });
    }
});

// TEACHER: URL for a returned corrected PDF.
router.get("/teacher/assessments/:assessmentId/submissions/:studentId/corrected-url", protect, authorize("teacher"), async (req, res) => {
    try {
        const assessment = await getManagedAssessment(req.params.assessmentId, idOf(req.user));
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found or access denied." });
        const correction = await AssessmentCorrection.findOne({ assessment: assessment._id, student: req.params.studentId });
        const latest = correction?.versions?.[correction.versions.length - 1];
        if (!latest?.correctedFile?.key) return res.status(404).json({ success: false, message: "No corrected PDF was uploaded." });
        res.json({ success: true, url: await signFile(latest.correctedFile.key, latest.correctedFile.originalName, "inline") });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to open corrected paper." });
    }
});

// STUDENT: view own correction and a secure URL for the returned PDF, if supplied.
router.get("/student/assessments/:assessmentId/correction", protect, authorize("student"), async (req, res) => {
    try {
        const studentId = idOf(req.user);
        const assessment = await WeeklyAssessment.findOne({ _id: req.params.assessmentId, recipientStudentIds: studentId });
        if (!assessment) return res.status(404).json({ success: false, message: "Assessment not found." });
        const correction = await AssessmentCorrection.findOne({ assessment: assessment._id, student: studentId });
        const latest = correction?.versions?.[correction.versions.length - 1];
        if (!latest) return res.status(404).json({ success: false, message: "Your corrected paper is not available yet." });
        let correctedPaperUrl = null;
        if (latest.correctedFile?.key) correctedPaperUrl = await signFile(latest.correctedFile.key, latest.correctedFile.originalName, "inline");
        correction.studentViewedAt = new Date();
        await correction.save();
        const submission = await AssessmentSubmission.findOne({ assessment: assessment._id, student: studentId });
        if (submission) { submission.status = "Viewed"; await submission.save(); }
        res.json({ success: true, correction: {
            marksObtained: latest.marksObtained, maxMarks: latest.maxMarks,
            remarks: latest.remarks, correctionMode: latest.correctionMode,
            annotations: latest.annotations, returnedAt: latest.returnedAt,
            correctedPaperUrl
        } });
    } catch (error) {
        console.error("STUDENT VIEW CORRECTION ERROR:", error);
        res.status(500).json({ success: false, message: "Unable to load corrected paper." });
    }
});

// Multer errors (file type/size) are returned as readable client errors.
router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError || error) {
        return res.status(400).json({ success: false, message: error.message || "File upload failed." });
    }
    next();
});

module.exports = router;
