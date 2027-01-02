const WhatsAppFormData = require("form-data");
console.log("FOUNDER ROUTES LOADED");
console.log("🔥 ADMISSION ROUTE FILE LOADED");
const fs = require("fs");
const {
    sendFacultyApplicationEmail
} = require("../services/emailService");

const sendWhatsApp = require("../utils/sendWhatsApp");
const facultyAgreement =
require("../agreement/facultyAgreement");
const TeacherApplication = require("../models/TeacherApplication");
const Counter =
require("../models/Counter");
const Admission = require("../models/Admission");
const AdmissionEnquiry =
require("../models/AdmissionEnquiry");

const AdmissionAccount =
require("../models/AdmissionAccount");

const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const PeriodAssignment = require("../models/PeriodAssignment");
const PeriodChapter =
require("../models/PeriodChapter");
const axios = require("axios");
const multer = require("multer");

const express = require("express");
const router = express.Router();
const founderController = require("../controllers/founderController")
const {
    sendWhatsAppMessage,
    sendStudentAccountWhatsApp,
    sendAdmissionAccountPDF
} = require("../services/whatsappService");
const {
    buildStudentLoginMessage
} = require("../utils/whatsappTemplates");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const User = require("../models/User");

const { generateAdmissionCredentialPdf } = require("../services/admissionCredentialPdf");
const TeacherPayment = require("../models/TeacherPayment");
const {
    createTeacherPaymentReceipt
} = require("../services/teacherSalaryReceipt");

const {
    sendWhatsAppDocument,
    sendFeeReceiptTemplate
} = require("../services/sendWhatsApp");

const TeacherLeave = require("../models/TeacherLeave");
const DailyClassRegister =
    require("../models/DailyClassRegister");


const MonthlyFee = require("../models/MonthlyFee");
const MissedClassCredit = require("../models/MissedClassCredit");

const FinanceCategory = require("../models/FinanceCategory");
const IncomeExpense = require("../models/IncomeExpense");
const Marks = require("../models/Marks");
const Assessment = require("../models/Assessment");
const AuditLog = require("../models/AuditLog");
const TeacherSchedule = require("../models/TeacherSchedule");
const TeacherStudentSchedule = require("../models/TeacherStudentSchedule");
const HomeworkAssignment = require("../models/HomeworkAssignment");
const HomeworkSubmission = require("../models/HomeworkSubmission");
const TeacherSession = require("../models/TeacherSession");
const TeacherAttendance = require("../models/TeacherAttendance");
const TeacherStudentMap = require("../models/TeacherStudentMap");
const Attendance = require("../models/Attendance");
const CompensationClass = require("../models/CompensationClass");
const Subject = require("../models/Subject");
const Category = require("../models/Category");
const { uploadFile } = require("../config/s3");
const FeeAdjustment = require("../models/FeeAdjustment");


const {
    generateDailyMeetSessions,
    generateMeetForSchedule
} = require("../services/dailyMeetSessionGenerator");




const { protect, authorize } = require("../middleware/authMiddleware");


// =============================================
// FEE RECEIPT PDF UPLOAD
// =============================================

const feeReceiptUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {

        if (file.mimetype !== "application/pdf") {
            return cb(new Error("Only PDF receipts are allowed"));
        }

        cb(null, true);
    }
});

// Schedule/student mapping compatibility helpers. TeacherSchedule is the primary record;
// PeriodAssignment mirrors are maintained for legacy live-class, attendance, and leave routes.

function normalizeScheduleAssignments(assignments, scheduleData = {}) {
    if (!Array.isArray(assignments)) return [];

    return assignments
        .filter(a => a && (a.studentId || a.student?._id || a.student))
        .map(a => ({
            student: a.studentId || a.student?._id || a.student,
            subjects: Array.isArray(a.subjects)
                ? a.subjects
                : (scheduleData.subject || []),
            languages: Array.isArray(a.languages)
                ? a.languages
                : (scheduleData.language || []),
            eca: Array.isArray(a.eca)
                ? a.eca
                : (scheduleData.eca || [])
        }));
}

function timeToMinutes(time) {
    if (!/^\d{2}:\d{2}$/.test(time || "")) return NaN;

    const [hours, minutes] = time.split(":").map(Number);

    if (hours > 23 || minutes > 59) return NaN;

    return hours * 60 + minutes;
}

async function findTeacherScheduleClash({
    teacher,
    day,
    startTime,
    endTime,
    excludeId = null
}) {
    const start = timeToMinutes(startTime);
    const end = timeToMinutes(endTime);

    if (
        !teacher ||
        !day ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start
    ) {
        return {
            invalid: true,
            message: "Please select a teacher and enter a valid day and time."
        };
    }

    const query = { teacher, day };

    if (excludeId) {
        query._id = { $ne: excludeId };
    }

    const existingSchedules = await TeacherStudentSchedule.find(query);

    const clash = existingSchedules.find(schedule => {
        const oldStart = timeToMinutes(schedule.startTime);
        const oldEnd = timeToMinutes(schedule.endTime);

        if (!Number.isFinite(oldStart) || !Number.isFinite(oldEnd)) {
            return false;
        }

        // Require at least a 2-minute gap between classes.
        return start < oldEnd + 2 && end > oldStart - 2;
    });

    if (!clash) return null;

    return {
        clash: true,
        message:
            `Teacher already has a class on ${day}, ` +
            `${clash.startTime}–${clash.endTime}. ` +
            "Keep at least a 2-minute gap between classes."
    };
}

async function syncLegacyPeriodAssignments(schedule) {
    await PeriodAssignment.deleteMany({ teacherSchedule: schedule._id });
    const activityNames = [...new Set([...(schedule.subject || []), ...(schedule.language || []), ...(schedule.eca || [])].filter(Boolean))];
    const activities = activityNames.length ? activityNames : [""];
    for (const activity of activities) {
        const assignments = (schedule.assignments || []).filter(a =>
            !activity || (a.subjects || []).includes(activity) || (a.languages || []).includes(activity) || (a.eca || []).includes(activity)
        ).map(a => ({ student: a.student, subjects: a.subjects || [], languages: a.languages || [], eca: a.eca || [] }));
        await PeriodAssignment.create({
            teacherSchedule: schedule._id, teacher: schedule.teacher, assistantTeacher: schedule.assistantTeacher || null,
            className: schedule.className, subject: activity, day: schedule.day, startTime: schedule.startTime, endTime: schedule.endTime, assignments
        });
    }
}



/* =========================================================
   CREATE ADMIN
   FOUNDER ONLY
   ========================================================= */

router.post(
    "/create-admin",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
                name,
                mobile,
                address,
                email
            } = req.body;


            // ================= VALIDATION =================

            if (!name || !name.trim()) {

                return res.status(400).json({
                    success: false,
                    message: "Admin name is required."
                });

            }

            if (!mobile || !mobile.trim()) {

                return res.status(400).json({
                    success: false,
                    message: "Mobile number is required."
                });

            }

            if (!address || !address.trim()) {

                return res.status(400).json({
                    success: false,
                    message: "Address is required."
                });

            }

            if (!email || !email.trim()) {

                return res.status(400).json({
                    success: false,
                    message: "Email ID is required."
                });

            }


            // ================= CONTACT EMAIL CHECK =================

            const existingContactEmail =
                await User.findOne({
                    adminEmail: email.trim().toLowerCase()
                });

            if (existingContactEmail) {

                return res.status(400).json({
                    success: false,
                    message: "This Admin email ID is already registered."
                });

            }


            // ================= GENERATE ADMIN ID =================

            const adminCounter =
                await Counter.findByIdAndUpdate(
                    "admin",
                    {
                        $inc: {
                            sequenceValue: 1
                        }
                    },
                    {
                        new: true,
                        upsert: true
                    }
                );


            const adminId =
                `GPA-Admin${adminCounter.sequenceValue}`;


            // ================= GENERATE LOGIN ID =================

            let baseName =
                name
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, "");


            if (!baseName) {

                baseName = "admin";

            }


            let loginEmail =
                `${baseName}@gpaadmin.com`;


            // ================= CHECK LOGIN ID =================

            let loginExists =
                await User.findOne({
                    email: loginEmail
                });


            let loginNumber = 2;


            while (loginExists) {

                loginEmail =
                    `${baseName}${loginNumber}@gpaadmin.com`;

                loginExists =
                    await User.findOne({
                        email: loginEmail
                    });

                loginNumber++;

            }


            // ================= FIXED INITIAL PASSWORD =================

            const initialPassword =
                "GPAadmin@1";


            // ================= CREATE ADMIN =================

            const admin =
                new User({

                    name:
                        name.trim(),

                    email:
                        loginEmail,

                    password:
                        initialPassword,

                    role:
                        "admin",

                    adminId:
                        adminId,

                    adminEmail:
                        email.trim().toLowerCase(),

                    mobile:
                        mobile.trim(),

                    address:
                        address.trim()

                });


            await admin.save();


            // ================= RESPONSE =================

            return res.status(201).json({

                success: true,

                message:
                    "Admin created successfully.",

                admin: {

                    adminId:
                        admin.adminId,

                    name:
                        admin.name,

                    mobile:
                        admin.mobile,

                    address:
                        admin.address,

                    email:
                        admin.adminEmail,

                    loginId:
                        admin.email,

                    password:
                        initialPassword,

                    role:
                        admin.role

                }

            });


        } catch (error) {

            console.error(
                "CREATE ADMIN ERROR:",
                error
            );


            return res.status(500).json({

                success: false,

                message:
                    "Error creating Admin."

            });

        }

    }
);


/* ================= ADD TEACHER ================= */

router.post("/add-teacher", async (req, res) => {
    try {
        const token = req.headers.authorization?.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const founder = await User.findById(decoded.id);
        if (!founder || founder.role !== "founder") {
            return res.status(403).json({ message: "Access denied" });
        }

        const {
            name, email, password, subject, eca, language,
            mobile, whatsapp, experience,
            salaryMonth, sessionsWeek, salarySession, meetingLink
            
        } = req.body;

        const existing = await User.findOne({ email });
        if (existing) {
            return res.status(400).json({ message: "Teacher already exists" });
        }

        // ================= GENERATE TEACHER ID =================

const teacherCounter = await Counter.findByIdAndUpdate(
    "teacher",
    {
        $inc: {
            sequenceValue: 1
        }
    },
    {
        new: true,
        upsert: true
    }
);

const generatedTeacherId =
    `GPA-T${teacherCounter.sequenceValue}`;


// ================= CREATE TEACHER =================

const teacher = new User({

    name,
    email,
    password,

    role: "teacher",

    teacherId:
        generatedTeacherId,

    subject,
    eca,
    language,

    mobile,
    whatsapp,

    experience,

    salaryMonth,

    sessionsWeek,

    salarySession,

    meetingLink

});

        await teacher.save();

        res.status(201).json({ message: "Teacher created successfully" });

    } catch (error) {
        res.status(500).json({ message: "Error creating teacher" });
    }
});

/* ================= GET ADMINS ================= */

router.get(
    "/admins",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {

            const admins = await User.find({
                role: "admin"
            })
            .select("name adminId adminEmail mobile address createdAt")
            .sort({ createdAt: 1 });

            res.json({
                success: true,
                admins
            });

        } catch (error) {

            console.error("GET ADMINS ERROR:", error);

            res.status(500).json({
                success: false,
                message: "Error loading Admin list."
            });

        }
    }
);

/* ================= GET TEACHERS ================= */

router.get("/teachers", founderController.getTeachers);


/* ================= GENERATE MISSING TEACHER IDS ================= */

router.post(
    "/generate-missing-teacher-ids",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const teachers = await User.find({
                role: "teacher",
                $or: [
                    { teacherId: { $exists: false } },
                    { teacherId: null },
                    { teacherId: "" }
                ]
            }).sort({
                createdAt: 1
            });

            if (!teachers.length) {

                return res.json({
                    message: "All teachers already have Teacher IDs."
                });

            }

            const counter =
                await Counter.findByIdAndUpdate(
                    "teacher",
                    {
                        $inc: {
                            sequenceValue: teachers.length
                        }
                    },
                    {
                        new: true,
                        upsert: true
                    }
                );

            const firstNumber =
                counter.sequenceValue - teachers.length + 1;

            for (
                let i = 0;
                i < teachers.length;
                i++
            ) {

                teachers[i].teacherId =
                    `GPA-T${firstNumber + i}`;

                await teachers[i].save();

            }

            res.json({
                message:
                    "Teacher IDs generated successfully.",
                count:
                    teachers.length
            });

        } catch (error) {

            console.error(
                "Teacher ID migration error:",
                error
            );

            res.status(500).json({
                message:
                    "Error generating teacher IDs."
            });

        }

    }
);
/* ================= ANALYTICS ================= */

router.get("/analytics", async (req, res) => {
    try {
        const token = req.headers.authorization?.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const founder = await User.findById(decoded.id);
        if (!founder || founder.role !== "founder") {
            return res.status(403).json({ message: "Access denied" });
        }

        const totalStudents = await User.countDocuments({ role: "student" });
        const totalTeachers = await User.countDocuments({ role: "teacher" });
        const totalAssessments = await Assessment.countDocuments();

        const marks = await Marks.find();
        const average =
            marks.length > 0
                ? marks.reduce((sum, m) => sum + m.marksObtained, 0) / marks.length
                : 0;

        const pendingModifications = await Marks.countDocuments({
            modificationRequested: true
        });

        const recentActivities = await AuditLog.find()
            .sort({ createdAt: -1 })
            .limit(5);

        res.json({
            totalStudents,
            totalTeachers,
            totalAssessments,
            averageMarks: average.toFixed(2),
            pendingModifications,
            recentActivities
        });

    } catch (error) {
        res.status(500).json({ message: "Error loading analytics" });
    }
});

/* ================= STUDENT ID GENERATOR ================= */

async function getNextStudentId(){

    const counter =
        await Counter.findByIdAndUpdate(

            "student",

            {
                $inc:{
                    sequenceValue:1
                }
            },

            {
                new:true,
                upsert:true
            }

        );

    return `GPA-${String(counter.sequenceValue).padStart(4, "0")}`;

}

async function getNextStudentId(){

    const counter =
        await Counter.findByIdAndUpdate(

            "student",

            {
                $inc:{
                    sequenceValue:1
                }
            },

            {
                new:true,
                upsert:true
            }

        );

    return `GPA-${String(counter.sequenceValue).padStart(4, "0")}`;

}

/* ================= EXISTING STUDENT ID MIGRATION ================= */

router.post(
    "/generate-missing-student-ids",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const students = await User.find({
                role: "student",
                $or: [
                    { studentId: { $exists: false } },
                    { studentId: null },
                    { studentId: "" }
                ]
            }).sort({ createdAt: 1 });

            const generatedIds = [];

            for (const student of students) {

                const studentId = await getNextStudentId();

                student.studentId = studentId;

                await student.save();

                generatedIds.push({
                    name: student.name,
                    studentId
                });

            }

            res.json({
                success: true,
                count: generatedIds.length,
                students: generatedIds
            });

        } catch (error) {

            console.log(
                "STUDENT ID MIGRATION ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Error generating student IDs"
            });

        }

    }
);

/* ================= STUDENT CRUD ================= */

router.get("/students", async (req,res)=>{
    const students = await User.find({ role: "student" });
    res.json({ students });
});

/* ================= FINANCE CATEGORIES ================= */

router.get(
    "/finance-categories",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const categories =
                await FinanceCategory.find({
                    active: true
                })
                .sort({
                    type: 1,
                    category: 1
                });

            res.json({

                success: true,

                categories

            });

        } catch (error) {

            console.log(
                "FINANCE CATEGORY ERROR:",
                error
            );

            res.status(500).json({

                success: false,

                message:
                    "Error loading finance categories"

            });

        }

    }
);


/* ================= SAVE INCOME / EXPENSE ================= */

router.post(
    "/finance-transaction",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
                date,
                type,
                category,
                subCategory,
                description,
                amount
            } = req.body;


            // ================= BASIC VALIDATION =================

            if (!date) {

                return res.status(400).json({
                    success: false,
                    message: "Date is required"
                });

            }


            if (
                type !== "Income" &&
                type !== "Expense"
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid transaction type"
                });

            }


            if (!category) {

                return res.status(400).json({
                    success: false,
                    message: "Category is required"
                });

            }


            if (!subCategory) {

                return res.status(400).json({
                    success: false,
                    message: "Sub Category is required"
                });

            }


            // ================= DATE VALIDATION =================

            const transactionDate =
                new Date(date);


            if (
                Number.isNaN(
                    transactionDate.getTime()
                )
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid transaction date"
                });

            }


            // ================= AMOUNT VALIDATION =================

            const transactionAmount =
                Number(amount);


            if (
                !Number.isFinite(
                    transactionAmount
                ) ||
                transactionAmount < 0
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid transaction amount"
                });

            }


            // ================= VERIFY CATEGORY =================

            const financeCategory =
                await FinanceCategory.findOne({

                    type,

                    category,

                    active: true

                });


            if (!financeCategory) {

                return res.status(400).json({
                    success: false,
                    message:
                        "Selected Category does not exist"
                });

            }


            // ================= VERIFY SUB CATEGORY =================

            const subCategoryExists =
                financeCategory.subCategories
                    .includes(subCategory);


            if (!subCategoryExists) {

                return res.status(400).json({
                    success: false,
                    message:
                        "Selected Sub Category does not belong to the selected Category"
                });

            }


            // ================= CREATE TRANSACTION =================

            const transaction =
                new IncomeExpense({

                    date:
                        transactionDate,

                    type,

                    category,

                    subCategory,

                    description:
                        description || "",

                    amount:
                        transactionAmount,

                    createdBy:
                        req.user
                            ? req.user._id
                            : null

                });


            await transaction.save();


            // ================= RESPONSE =================

            res.status(201).json({

                success: true,

                message:
                    "Income / Expense saved successfully",

                transaction

            });


        } catch (error) {

            console.log(
                "SAVE FINANCE TRANSACTION ERROR:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Error saving income / expense"

            });

        }

    }
);

// ==========================================================
// UPDATE FINANCE TRANSACTION
// ==========================================================

router.put(
    "/finance-transaction/:id",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
                date,
                type,
                category,
                subCategory,
                description,
                amount
            } = req.body;


            // ================= VALIDATION =================

            if (
                !date ||
                !type ||
                !category ||
                !subCategory ||
                amount === undefined
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Date, type, category, sub category and amount are required."

                });

            }


            if (
                !["Income", "Expense"].includes(type)
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid transaction type."

                });

            }


            const transactionDate =
                new Date(date);


            if (
                Number.isNaN(
                    transactionDate.getTime()
                )
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid transaction date."

                });

            }


            const transactionAmount =
                Number(amount);


            if (
                !Number.isFinite(
                    transactionAmount
                ) ||
                transactionAmount < 0
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid transaction amount."

                });

            }


            // ================= CHECK CATEGORY =================

            const financeCategory =
                await FinanceCategory.findOne({

                    type: type,

                    category: category,

                    active: true

                });


            if (!financeCategory) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid finance category."

                });

            }


            if (
                !financeCategory.subCategories.includes(
                    subCategory
                )
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid finance sub category."

                });

            }


            // ================= FIND TRANSACTION =================

            const transaction =
                await IncomeExpense.findById(
                    req.params.id
                );


            if (!transaction) {

                return res.status(404).json({

                    success: false,

                    message:
                        "Finance transaction not found."

                });

            }


            // ================= UPDATE =================

            transaction.date =
                transactionDate;

            transaction.type =
                type;

            transaction.category =
                category;

            transaction.subCategory =
                subCategory;

            transaction.description =
                description || "";

            transaction.amount =
                transactionAmount;


            await transaction.save();


            // ================= RESPONSE =================

            return res.status(200).json({

                success: true,

                message:
                    "Finance transaction updated successfully.",

                transaction

            });


        } catch (error) {

            console.error(
                "UPDATE FINANCE TRANSACTION ERROR:",
                error
            );


            return res.status(500).json({

                success: false,

                message:
                    "Unable to update finance transaction."

            });

        }

    }
);

// ==========================================================
// DELETE FINANCE TRANSACTION
// ==========================================================

router.delete(
    "/finance-transaction/:id",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const transaction =
                await IncomeExpense.findById(
                    req.params.id
                );


            if (!transaction) {

                return res.status(404).json({

                    success: false,

                    message:
                        "Finance transaction not found."

                });

            }


            await IncomeExpense.findByIdAndDelete(
                req.params.id
            );


            return res.status(200).json({

                success: true,

                message:
                    "Finance transaction deleted successfully."

            });


        } catch (error) {

            console.error(
                "DELETE FINANCE TRANSACTION ERROR:",
                error
            );


            return res.status(500).json({

                success: false,

                message:
                    "Unable to delete finance transaction."

            });

        }

    }
);
/* ================= FINANCE TRANSACTION REPORT ================= */

router.get(
    "/finance-transactions",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
                view,
                date,
                month,
                year,
                type,
                category,
                subCategory
            } = req.query;


            // ==================================================
            // VALIDATE VIEW
            // ==================================================

            if (
                view !== "day" &&
                view !== "month"
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "View must be day or month"

                });

            }


            let startDate;
            let endDate;


            // ==================================================
            // DAY VIEW
            // ==================================================

            if (view === "day") {

                if (!date) {

                    return res.status(400).json({

                        success: false,

                        message:
                            "Date is required for day view"

                    });

                }


                // IST midnight

                startDate =
                    new Date(
                        `${date}T00:00:00+05:30`
                    );


                // Next IST midnight

                endDate =
                    new Date(
                        `${date}T00:00:00+05:30`
                    );

                endDate.setDate(
                    endDate.getDate() + 1
                );


            }


            // ==================================================
            // MONTH VIEW
            // ==================================================

            if (view === "month") {

                const selectedMonth =
                    Number(month);

                const selectedYear =
                    Number(year);


                if (
                    !selectedMonth ||
                    !selectedYear ||
                    selectedMonth < 1 ||
                    selectedMonth > 12
                ) {

                    return res.status(400).json({

                        success: false,

                        message:
                            "Valid month and year are required"

                    });

                }


                // JavaScript month is zero-based

                startDate =
                    new Date(
                        `${selectedYear}-${String(selectedMonth).padStart(2, "0")}-01T00:00:00+05:30`
                    );


                // First day of next month

                if (selectedMonth === 12) {

                    endDate =
                        new Date(
                            `${selectedYear + 1}-01-01T00:00:00+05:30`
                        );

                } else {

                    endDate =
                        new Date(
                            `${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}-01T00:00:00+05:30`
                        );

                }

            }


            // ==================================================
            // BUILD QUERY
            // ==================================================

            const query = {

                date: {

                    $gte: startDate,

                    $lt: endDate

                }

            };


            // Optional Type filter

            if (
                type === "Income" ||
                type === "Expense"
            ) {

                query.type = type;

            }


            // Optional Category filter

            if (category) {

                query.category =
                    category;

            }


            // Optional Sub Category filter

            if (subCategory) {

                query.subCategory =
                    subCategory;

            }


            // ==================================================
            // GET TRANSACTIONS
            // ==================================================

            const transactions =
                await IncomeExpense.find(query)

                    .populate(
                        "createdBy",
                        "name email"
                    )

                    .sort({
                        date: -1,
                        createdAt: -1
                    });


            // ==================================================
            // CALCULATE TOTALS
            // ==================================================

            let totalIncome = 0;

            let totalExpense = 0;


            transactions.forEach(
                transaction => {

                    const amount =
                        Number(
                            transaction.amount || 0
                        );


                    if (
                        transaction.type ===
                        "Income"
                    ) {

                        totalIncome +=
                            amount;

                    }


                    if (
                        transaction.type ===
                        "Expense"
                    ) {

                        totalExpense +=
                            amount;

                    }

                }
            );


            const netBalance =
                totalIncome -
                totalExpense;


            // ==================================================
            // RESPONSE
            // ==================================================

            res.json({

                success: true,

                view,

                startDate,

                endDate,

                transactions,

                totals: {

                    totalIncome,

                    totalExpense,

                    netBalance

                }

            });


        } catch (error) {

            console.log(
                "FINANCE TRANSACTION REPORT ERROR:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Error loading finance transactions"

            });

        }

    }
);
/* ================= MONTHLY FEE REPORT ================= */

router.get(
    "/fee-report",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const month = Number(req.query.month);
            const year = Number(req.query.year);

            if (
                !month ||
                !year ||
                month < 1 ||
                month > 12
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Valid month and year are required"
                });
            }

            // Get all students
            
// Get only students who have a monthly fee greater than zero
const students = await User.find({
    role: "student",
    monthlyFee: { $gt: 0 }
}).sort({
    name: 1
});


            // Get existing fee records for selected month
            const feeRecords = await MonthlyFee.find({
                month,
                year
            });

            // MANUAL FEE ADJUSTMENTS
const manualAdjustments = await FeeAdjustment.find({
    month,
    year,
    status: "Active"
});

// APPROVED MISSED-CLASS FEE CREDITS
const missedClassCredits = await MissedClassCredit.find({
    resolution: "FeeCredit",
    creditMonth: month,
    creditYear: year
});

            // Create quick lookup by student MongoDB ID
            const feeMap = {};

            feeRecords.forEach(record => {

                feeMap[
                    record.student.toString()
                ] = record;

            });

            // Group adjustments by student
const adjustmentMap = {};

manualAdjustments.forEach(item => {
    const id = item.student.toString();

    if (!adjustmentMap[id]) {
        adjustmentMap[id] = {
            classCredit: 0,
            advance: 0,
            additionalCharge: 0
        };
    }

    if (item.adjustmentType === "Credit") {
        if (item.reason.trim().toLowerCase() === "advance") {
            adjustmentMap[id].advance += Number(item.amount || 0);
        } else {
            adjustmentMap[id].classCredit += Number(item.amount || 0);
        }
    }

    if (item.adjustmentType === "AdditionalCharge") {
        adjustmentMap[id].additionalCharge += Number(item.amount || 0);
    }
});

// Add approved missed-class credits
missedClassCredits.forEach(item => {
    const id = item.student.toString();

    if (!adjustmentMap[id]) {
        adjustmentMap[id] = {
            classCredit: 0,
            advance: 0,
            additionalCharge: 0
        };
    }

    adjustmentMap[id].classCredit += Number(item.creditAmount || 0);
});

            const report = students.map(student => {

                const record =
                    feeMap[student._id.toString()];

                    const adjustments =
    adjustmentMap[student._id.toString()] || {
        classCredit: 0,
        advance: 0,
        additionalCharge: 0
    };

const actualFee = Number(student.monthlyFee || 0);

const classCredit = adjustments.classCredit;

const advance = adjustments.advance;

const additionalCharge = adjustments.additionalCharge;

const adjustedFee =
    Math.max(0, actualFee - classCredit + additionalCharge);

const feePaid = record
    ? Number(record.feePaid || 0)
    : 0;

const balance =
    adjustedFee - advance - feePaid;

                return {

    studentMongoId:
        student._id.toString(),

    studentId:
        student.studentId || "",

    studentName:
        student.name,


       teacherFees:
    record
        ? record.teacherFees || []
        : [],

                    actualFee:
    Number(student.monthlyFee || 0),

                    feePaid:
                        record
                            ? record.feePaid
                            : 0,

                    teacherFee:
                        record
                            ? record.teacherFee
                            : 0,

                    academyFee:
                        record
                            ? record.academyFee
                            : 0,

                    paymentStatus:
                        record
                            ? record.paymentStatus
                            : "Pending",

                    paymentDate:
                        record
                            ? record.paymentDate
                            : null,

                    paymentReference:
                        record
                            ? record.paymentReference
                            : "",

                    feeRecordId:
    record
        ? record._id
        : null,

whatsappReceiptStatus:
    record
        ? record.whatsappReceiptStatus || "Not Sent"
        : "Not Sent",

whatsappReceiptSentAt:
    record
        ? record.whatsappReceiptSentAt
        : null,

whatsappReceiptSent:
    record
        ? record.whatsappReceiptStatus === "Sent"
        : false

                };

            });

            // ================= TOTALS =================

            // ================= TOTALS =================

const totals = report.reduce(
    (total, student) => {

        total.actualFee += Number(student.actualFee || 0);
        total.classCredit += Number(student.classCredit || 0);
        total.adjustedFee += Number(student.adjustedFee || 0);
        total.advance += Number(student.advance || 0);
        total.feePaid += Number(student.feePaid || 0);
        total.balance += Number(student.balance || 0);
        total.teacherFee += Number(student.teacherFee || 0);
        total.academyFee += Number(student.academyFee || 0);

        return total;

    },
    {
        actualFee: 0,
        classCredit: 0,
        adjustedFee: 0,
        advance: 0,
        feePaid: 0,
        balance: 0,
        teacherFee: 0,
        academyFee: 0
    }
);

            res.json({

                success: true,

                month,

                year,

                report,

                totals

            });

        } catch (error) {

            console.log(
                "FEE REPORT ERROR:",
                error
            );

            res.status(500).json({

                success: false,

                message: "Error loading fee report"

            });

        }

    }
);



/* ==========================================================
   SEND STUDENT FEE RECEIPT THROUGH WHATSAPP
========================================================== */

router.post(
    "/send-fee-receipt-whatsapp",

    protect,
    authorize("founder"),

    feeReceiptUpload.single("receipt"),

    async (req, res) => {

        let feeRecord = null;

        try {

            // ==========================================
            // 1. GET FORM DATA
            // ==========================================

            const {
                studentId,
                month,
                year
            } = req.body;


            const selectedMonth = Number(month);
            const selectedYear = Number(year);


            // ==========================================
            // 2. VALIDATE PDF
            // ==========================================

            if (!req.file) {

                return res.status(400).json({
                    success: false,
                    message: "Fee receipt PDF is required."
                });

            }


            if (
                req.file.mimetype !== "application/pdf" ||
                req.file.buffer.subarray(0, 5).toString() !== "%PDF-"
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid PDF receipt."
                });

            }


            // ==========================================
            // 3. VALIDATE STUDENT AND FEE PERIOD
            // ==========================================

            if (
                !studentId ||
                !Number.isInteger(selectedMonth) ||
                !Number.isInteger(selectedYear) ||
                selectedMonth < 1 ||
                selectedMonth > 12 ||
                selectedYear < 2000
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid student ID, month or year."
                });

            }


            // ==========================================
            // 4. FIND STUDENT
            // ==========================================

            const student = await User.findOne({

                role: "student",

                studentId: String(studentId).trim()

            });


            if (!student) {

                return res.status(404).json({
                    success: false,
                    message: "Student not found."
                });

            }


            // ==========================================
            // 5. FIND MONTHLY FEE RECORD
            // ==========================================

            feeRecord = await MonthlyFee.findOne({

                student: student._id,

                month: selectedMonth,

                year: selectedYear

            });


            if (!feeRecord) {

                return res.status(404).json({
                    success: false,
                    message: "Monthly fee record not found."
                });

            }


            if (Number(feeRecord.feePaid || 0) <= 0) {

                return res.status(400).json({
                    success: false,
                    message: "No payment has been recorded for this student."
                });

            }


            // ==========================================
            // 6. GET PARENT WHATSAPP NUMBER
            // ==========================================

            let parentPhone =

                student.parentWhatsapp ||

                student.parentMobile ||

                student.whatsapp ||

                student.mobile ||

                "";


            parentPhone = String(parentPhone)
                .replace(/\D/g, "");


            // Add India country code if it is a 10-digit number

            if (/^[6-9]\d{9}$/.test(parentPhone)) {

                parentPhone = "91" + parentPhone;

            }


            if (!/^\d{11,15}$/.test(parentPhone)) {

                return res.status(400).json({

                    success: false,

                    message: "Valid parent WhatsApp number is not available."

                });

            }


            // ==========================================
            // 7. PREPARE TEMPLATE PARAMETERS
            // ==========================================

            const monthNames = [

                "January",
                "February",
                "March",
                "April",
                "May",
                "June",
                "July",
                "August",
                "September",
                "October",
                "November",
                "December"

            ];


            const parentName =
                student.parentName || "Parent";


            const studentName =
                student.name || "Student";


            const feeMonth =
                `${monthNames[selectedMonth - 1]} ${selectedYear}`;


            const amountPaid =
                Number(feeRecord.feePaid)
                    .toLocaleString("en-IN");


            const paymentDate =
                feeRecord.paymentDate

                    ? new Date(feeRecord.paymentDate)
                        .toLocaleDateString("en-IN")

                    : new Date()
                        .toLocaleDateString("en-IN");


            // ==========================================
            // 8. UPDATE STATUS TO SENDING
            // ==========================================

            feeRecord.whatsappReceiptStatus = "Sending";

            feeRecord.whatsappReceiptNumber = parentPhone;

            feeRecord.whatsappReceiptError = "";

            await feeRecord.save();


            // ==========================================
            // 9. SEND PDF USING META TEMPLATE
            // ==========================================

            const safeStudentId =
                String(student.studentId)
                    .replace(/[^a-zA-Z0-9_-]/g, "_");


            const filename =
                req.file.originalname ||
                `${safeStudentId}_Fee_Receipt_${selectedMonth}_${selectedYear}.pdf`;


            const result = await sendFeeReceiptTemplate({

                to: parentPhone,

                pdfBuffer: req.file.buffer,

                filename: filename,

                parentName: parentName,

                studentName: studentName,

                feeMonth: feeMonth,

                amountPaid: amountPaid,

                paymentDate: paymentDate

            });


            // ==========================================
            // 10. SAVE SUCCESS STATUS
            // ==========================================

            feeRecord.whatsappReceiptStatus = "Sent";

            feeRecord.whatsappReceiptSentAt = new Date();

            feeRecord.whatsappReceiptError = "";

            await feeRecord.save();


            return res.status(200).json({

                success: true,

                message: "Fee receipt sent successfully.",

                sentAt: feeRecord.whatsappReceiptSentAt,

                messageId: result.messageId

            });


        } catch (error) {


            // ==========================================
            // 11. SAVE FAILURE STATUS
            // ==========================================

            console.error(

                "FEE RECEIPT WHATSAPP ERROR:",

                error.response?.data || error.message

            );


            if (feeRecord) {

                feeRecord.whatsappReceiptStatus = "Failed";

                feeRecord.whatsappReceiptError = String(

                    error.response?.data?.error?.message ||

                    error.message ||

                    "WhatsApp sending failed."

                ).substring(0, 500);


                await feeRecord.save().catch(saveError => {

                    console.error(
                        "FEE RECEIPT STATUS SAVE ERROR:",
                        saveError.message
                    );

                });

            }


            return res.status(500).json({

                success: false,

                message:

                    error.response?.data?.error?.message ||

                    "Unable to send fee receipt through WhatsApp."

            });

        }

    }

);


/* ================= SAVE MONTHLY FEE ================= */

/* ================= SAVE MONTHLY FEE + FINANCE ================= */

router.post(
    "/fee-record",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
    studentId,
    month,
    year,
    actualFee,
    feePaid,
    teacherFee,
    teacherFees,
    academyFee
} = req.body;


            // ================= VALIDATION =================

            if (!studentId) {

                return res.status(400).json({
                    success: false,
                    message: "Student ID is required"
                });

            }


            const selectedMonth = Number(month);
            const selectedYear = Number(year);

            if (
                !selectedMonth ||
                !selectedYear ||
                selectedMonth < 1 ||
                selectedMonth > 12
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid month or year"
                });

            }


            const paidAmount =
                Number(feePaid);

            const teacherAmount =
                Number(teacherFee);


            if (
                !Number.isFinite(paidAmount) ||
                paidAmount < 0
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid Fee Paid amount"
                });

            }


            if (
                !Number.isFinite(teacherAmount) ||
                teacherAmount < 0
            ) {

                return res.status(400).json({
                    success: false,
                    message: "Invalid Teacher Fee amount"
                });

            }


            


            // ================= FIND STUDENT =================

            const student = await User.findOne({
                role: "student",
                studentId: studentId
            });


            if (!student) {

                return res.status(404).json({
                    success: false,
                    message: "Student not found"
                });

            }


            // ================= FIND EXISTING FEE RECORD =================

            let feeRecord =
                await MonthlyFee.findOne({

                    student: student._id,

                    month: selectedMonth,

                    year: selectedYear

                });


            // ================= ACADEMY FEE =================

            const academyAmount =
                paidAmount - teacherAmount;


            // ================= CREATE MONTHLY FEE =================

            if (!feeRecord) {

                feeRecord = new MonthlyFee({

                    student: student._id,

                    studentId: student.studentId,

                    studentName: student.name,

                    month: selectedMonth,

                    year: selectedYear,

                    actualFee:
                        Number(student.monthlyFee || 0),

                        classCredit,
adjustedFee,
advance,
balance,

                    feePaid:
                        paidAmount,

                    teacherFee:
    teacherAmount,

teacherFees:
    (teacherFees || []).map(item => ({

        teacher:
            item.teacherId,

        teacherName:
            item.teacherName || "",

        amount:
            Number(item.amount) || 0

    })),

academyFee:
    academyAmount,

                    paymentStatus:
                        paidAmount === 0
                            ? "Pending"
                            : paidAmount >= Number(student.monthlyFee || 0)
                                ? "Paid"
                                : "Partial",

                    paymentDate:
                        paidAmount > 0
                            ? new Date()
                            : null

                });

            }


            // ================= UPDATE MONTHLY FEE =================

            else {


                feeRecord.actualFee =
    Number(student.monthlyFee || 0);

                feeRecord.feePaid =
                    paidAmount;

                feeRecord.teacherFee =
    teacherAmount;

feeRecord.teacherFees =
    (teacherFees || []).map(item => ({

        teacher:
            item.teacherId,

        teacherName:
            item.teacherName || "",

        amount:
            Number(item.amount) || 0

    }));

feeRecord.academyFee =
    academyAmount;

                feeRecord.paymentStatus =
                    paidAmount === 0
                        ? "Pending"
                        : paidAmount >= feeRecord.actualFee
                            ? "Paid"
                            : "Partial";

                feeRecord.paymentDate =
                    paidAmount > 0
                        ? new Date()
                        : null;

            }


            await feeRecord.save();


            // ==========================================================
            // FINANCE INTEGRATION
            // ==========================================================

            /*
             * We use a unique internal marker inside description.
             *
             * This allows us to find the exact finance transaction
             * again when the Founder edits the monthly fee.
             *
             * No duplicate transactions will be created.
             */


            const financeDate =
                feeRecord.paymentDate || new Date();


            // ==========================================================
            // 1. FEE PAID → INCOME
            // ==========================================================

            const incomeMarker =
                `[MONTHLY_FEE:${feeRecord._id}:FEE_PAID]`;


            const incomeDescription =
                `${student.name} ${incomeMarker}`;


            const existingIncome =
                await IncomeExpense.findOne({

                    type: "Income",

                    category: "Student Fees",

                    subCategory: "Monthly Tuition Fees",

                    description: incomeDescription

                });


            if (paidAmount > 0) {

                if (existingIncome) {

                    existingIncome.date =
                        financeDate;

                    existingIncome.amount =
                        paidAmount;

                    existingIncome.createdBy =
                        req.user
                            ? req.user._id
                            : null;

                    await existingIncome.save();

                }

                else {

                    await IncomeExpense.create({

                        date:
                            financeDate,

                        type:
                            "Income",

                        category:
                            "Student Fees",

                        subCategory:
                            "Monthly Tuition Fees",

                        description:
                            incomeDescription,

                        amount:
                            paidAmount,

                        createdBy:
                            req.user
                                ? req.user._id
                                : null

                    });

                }

            }

            else {

                if (existingIncome) {

                    await IncomeExpense.findByIdAndDelete(
                        existingIncome._id
                    );

                }

            }


            // ==========================================================
            // 2. TEACHER FEE → EXPENSE
            // ==========================================================

            const teacherMarker =
                `[MONTHLY_FEE:${feeRecord._id}:TEACHER_FEE]`;


            const teacherDescription =
                `${student.name} ${teacherMarker}`;


            const existingTeacherExpense =
                await IncomeExpense.findOne({

                    type: "Expense",

                    category: "Teacher Payments",

                    subCategory: "Teacher Fees",

                    description: teacherDescription

                });


            if (teacherAmount > 0) {

                if (existingTeacherExpense) {

                    existingTeacherExpense.date =
                        financeDate;

                    existingTeacherExpense.amount =
                        teacherAmount;

                    existingTeacherExpense.createdBy =
                        req.user
                            ? req.user._id
                            : null;

                    await existingTeacherExpense.save();

                }

                else {

                    await IncomeExpense.create({

                        date:
                            financeDate,

                        type:
                            "Expense",

                        category:
                            "Teacher Payments",

                        subCategory:
                            "Teacher Fees",

                        description:
                            teacherDescription,

                        amount:
                            teacherAmount,

                        createdBy:
                            req.user
                                ? req.user._id
                                : null

                    });

                }

            }

            else {

                if (existingTeacherExpense) {

                    await IncomeExpense.findByIdAndDelete(
                        existingTeacherExpense._id
                    );

                }

            }


            // ================= RESPONSE =================

            res.json({

                success: true,

                message:
                    "Monthly fee and finance records saved successfully",

                feeRecord

            });


        } catch (error) {

            console.log(
                "SAVE MONTHLY FEE + FINANCE ERROR:",
                error
            );

            res.status(500).json({

                success: false,

                message:
                    "Error saving monthly fee and finance records"

            });

        }

    }
);

router.post("/student", protect, authorize("founder"), async (req,res)=>{
    try{
        const {
    name,
    grade,
    board,
    mobile,
    monthlyFee,
    subject,
    eca,
    language
} = req.body;

const studentId = await getNextStudentId();

        const email =
        name.toLowerCase().replace(/\s/g,"") +
        Math.floor(Math.random()*1000) +
        "@student.com";

        const password = Math.random().toString(36).slice(-6);

        const student = new User({
    name,
    email,
    password,

    grade,
    board,
    mobile,

    studentId,
    monthlyFee: Number(monthlyFee) || 0,

    role:"student",

    loginEmail: email,
    loginPassword: password,

    subject: subject || [],
    eca: eca || [],
    language: language || []
});
        await student.save();

       res.json({
    message:"Student added successfully",
    studentId,
    login:{ email, password }
});

    }catch(error){
        res.status(500).json({ message:"Server error" });
    }
});

router.put(
    "/student/:id",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {

            const student = await User.findById(req.params.id);

            if (!student) {
                return res.status(404).json({
                    message: "Student not found"
                });
            }

            // UPDATE STUDENT INFORMATION
            const allowedFields = [
                "name",
                "grade",
                "board",
                "subject",
                "eca",
                "language",
                "mobile",
                "whatsapp",
                "parentName",
                "studentDOB",
                "parentMobile",
                "parentWhatsapp",
                "parentEmail",
                "courses",
                "selectedPlan",
                "totalAmount",
                "utr",
                "address",
                "monthlyFee",
                "loginEmail"
            ];

            allowedFields.forEach(field => {
                if (req.body[field] !== undefined) {
                    student[field] = req.body[field];
                }
            });

            // UPDATE PASSWORD ONLY IF PROVIDED
            if (req.body.password && req.body.password.trim() !== "") {
                student.password = req.body.password;
                student.loginPassword = req.body.password;
            }

            await student.save();

            res.json({
                message: "Student updated successfully",
                student
            });

        } catch (error) {

            console.error("Student update error:", error);

            res.status(500).json({
                message: "Unable to update student"
            });

        }
    }
);

router.delete("/student/:id", async (req,res)=>{
    await User.findByIdAndDelete(req.params.id);
    res.json({ message:"Student deleted successfully" });
});

/* ================= SCHEDULE ================= */

router.post("/add-schedule", protect, authorize("founder"), async (req, res) => {
    try {
        const payload = {
            teacher: req.body.teacher || req.body.teacherId, assistantTeacher: req.body.assistantTeacher || null,
            day: req.body.day, className: req.body.className,
            subject: Array.isArray(req.body.subject) ? req.body.subject : (req.body.subject ? [req.body.subject] : []),
            eca: Array.isArray(req.body.eca) ? req.body.eca : (req.body.eca ? [req.body.eca] : []),
            language: Array.isArray(req.body.language) ? req.body.language : (req.body.language ? [req.body.language] : []),
            startTime: req.body.startTime, endTime: req.body.endTime,
            assignments: normalizeScheduleAssignments(req.body.assignments, {
    subject: Array.isArray(req.body.subject) ? req.body.subject : (req.body.subject ? [req.body.subject] : []),
    language: Array.isArray(req.body.language) ? req.body.language : (req.body.language ? [req.body.language] : []),
    eca: Array.isArray(req.body.eca) ? req.body.eca : (req.body.eca ? [req.body.eca] : [])
})
        };

        const clashResult = await findTeacherScheduleClash({
    teacher: payload.teacher,
    day: payload.day,
    startTime: payload.startTime,
    endTime: payload.endTime
});

if (clashResult?.invalid) {
    return res.status(400).json({
        success: false,
        message: clashResult.message
    });
}

if (clashResult?.clash) {
    return res.status(409).json({
        success: false,
        clash: true,
        message: clashResult.message
    });
}
        const schedule = await TeacherStudentSchedule.create(payload);

        // ==========================================
// AUTOMATIC GOOGLE MEET SESSION GENERATION
// ==========================================

// AUTOMATIC GOOGLE MEET GENERATION FOR THIS NEW SCHEDULE
generateMeetForSchedule(schedule._id).catch(error => {
    console.error(
        "NEW SCHEDULE GOOGLE MEET ERROR:",
        error.response?.data || error.message
    );
});
        
        res.status(201).json({ success: true, message: "Schedule and student mapping saved", scheduleId: schedule._id, schedule });
    } catch (error) { res.status(500).json({ success: false, message: error.message }); }
});


router.get("/schedules", protect, authorize("founder"), async (req, res) => {
    try {
        const schedules = await TeacherStudentSchedule.find()
            .populate("teacher", "name subject teacherId mobile")
            .populate("assistantTeacher", "name teacherId mobile")
            .populate("assignments.student", "name studentId subject language eca")
            .sort({ day: 1, startTime: 1 });

        res.json({ schedules });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});


/* =========================================================
   FOUNDER - DAILY GOOGLE MEET SESSIONS
   Returns the generated Meet link for each scheduled period.
   ========================================================= */

router.get(
    "/daily-meet-sessions",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { date } = req.query;

            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return res.status(400).json({
                    success: false,
                    message: "Valid date is required."
                });
            }

            const [year, month, day] = date.split("-").map(Number);

            const startDate = new Date(
                Date.UTC(year, month - 1, day) - (330 * 60 * 1000)
            );

            const validDate = new Date(
                Date.UTC(year, month - 1, day)
            );

            if (
                validDate.getUTCFullYear() !== year ||
                validDate.getUTCMonth() !== month - 1 ||
                validDate.getUTCDate() !== day
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date."
                });
            }

            const endDate = new Date(
                startDate.getTime() + 86400000
            );

            const sessions = await TeacherSession.find({
                date: {
                    $gte: startDate,
                    $lt: endDate
                },
                sessionType: "Regular"
            })
                .populate("teacher", "name teacherId mobile")
                .sort({ startTime: 1 })
                .lean();

            const now = new Date();

            const safeSessions = sessions.map(session => {
                const expired =
                    !session.meetingExpiresAt ||
                    now >= new Date(session.meetingExpiresAt);

                return {
                    ...session,
                    meetingLink: expired
                        ? ""
                        : (session.meetingLink || "")
                };
            });

            return res.json({
                success: true,
                date,
                count: safeSessions.length,
                sessions: safeSessions
            });

        } catch (error) {
            console.error(
                "FOUNDER DAILY MEET SESSIONS ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to load daily Meet sessions."
            });
        }
    }
);

/* ==========================================
   DAILY SCHEDULE REGISTER & HOMEWORK STATUS
========================================== */

router.get(
    "/schedule-entry-status",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { date } = req.query;

            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return res.status(400).json({
                    success: false,
                    message: "Valid date is required."
                });
            }

            const [year, month, day] = date.split("-").map(Number);

            const startDate = new Date(year, month - 1, day);
            const endDate = new Date(year, month - 1, day + 1);

            if (
                startDate.getFullYear() !== year ||
                startDate.getMonth() !== month - 1 ||
                startDate.getDate() !== day
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date."
                });
            }

            const [registers, homework] = await Promise.all([

                DailyClassRegister.find({
                    date: {
                        $gte: startDate,
                        $lt: endDate
                    }
                }).select("periodAssignment"),

                HomeworkAssignment.find({
                    createdAt: {
                        $gte: startDate,
                        $lt: endDate
                    }
                }).select("schedule")

            ]);

            const registerIds = [
                ...new Set(
                    registers.map(item =>
                        String(item.periodAssignment)
                    )
                )
            ];

            const homeworkIds = [
                ...new Set(
                    homework.map(item =>
                        String(item.schedule)
                    )
                )
            ];

            return res.json({
                success: true,
                date,
                statuses: {
                    registers: registerIds,
                    homework: homeworkIds
                }
            });

        } catch (error) {

            console.error(
                "SCHEDULE ENTRY STATUS ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to load schedule entry statuses."
            });
        }
    }
);

/* =========================================================
   FOUNDER - EXACT SCHEDULE DETAILS
   ========================================================= */

router.get(
    "/schedule-details/:scheduleId",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { scheduleId } = req.params;
            const { date } = req.query;

            // Validate schedule ID
            if (!mongoose.isValidObjectId(scheduleId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid schedule ID."
                });
            }

            // Validate selected date
            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return res.status(400).json({
                    success: false,
                    message: "A valid selected date is required."
                });
            }

            const selectedDate = new Date(`${date}T00:00:00`);

            if (
                isNaN(selectedDate.getTime()) ||
                selectedDate.toISOString().slice(0, 10) !== date
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date."
                });
            }

            const nextDate = new Date(selectedDate);
            nextDate.setDate(nextDate.getDate() + 1);

            // 1. Exact schedule
            const schedule = await TeacherStudentSchedule.findById(scheduleId)
                .populate("teacher", "name teacherId")
                .populate("assistantTeacher", "name teacherId")
                .populate("assignments.student", "name studentId");

            if (!schedule) {
                return res.status(404).json({
                    success: false,
                    message: "Schedule not found."
                });
            }

            // 2. Exact schedule + selected date register
            const register = await DailyClassRegister.findOne({
                periodAssignment: schedule._id,
                date: {
                    $gte: selectedDate,
                    $lt: nextDate
                }
            })
                .populate("teacher", "name teacherId")
                .lean();

            // 3. Homework belonging only to this schedule
            const homework = await HomeworkAssignment.find({
                schedule: schedule._id
            })
                .populate("teacher", "name teacherId")
                .populate("assignedStudents", "name studentId")
                .sort({ createdAt: -1 })
                .lean();

            // 4. Submissions belonging only to this schedule's homework
            const homeworkIds = homework.map(item => item._id);

            const submissions = homeworkIds.length
                ? await HomeworkSubmission.find({
                    homework: { $in: homeworkIds }
                })
                    .populate("student", "name studentId")
                    .populate("reviewedBy", "name teacherId")
                    .sort({ submittedAt: -1 })
                    .lean()
                : [];

            const submissionsByHomework = {};

            for (const submission of submissions) {
                const key = String(submission.homework);

                if (!submissionsByHomework[key]) {
                    submissionsByHomework[key] = [];
                }

                submissionsByHomework[key].push(submission);
            }

            const homeworkWithSubmissions = homework.map(item => ({
                ...item,
                submissions:
                    submissionsByHomework[String(item._id)] || []
            }));

            return res.json({
                success: true,
                selectedDate: date,
                schedule,
                register,
                homework: homeworkWithSubmissions
            });

        } catch (error) {
            console.error("FOUNDER SCHEDULE DETAILS ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load schedule details."
            });
        }
    }
);



/* ==========================================
   GET ASSIGNED PERIODS FOR ONE STUDENT
========================================== */

router.get(
    "/student/:id/assigned-periods",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const studentId = req.params.id;

            if (!mongoose.isValidObjectId(studentId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid student ID"
                });
            }

            const student = await User.findOne({
                _id: studentId,
                role: "student"
            }).select("_id name");

            if (!student) {
                return res.status(404).json({
                    success: false,
                    message: "Student not found"
                });
            }

            const schedules = await TeacherStudentSchedule.find({
                "assignments.student": studentId
            })
                .populate("teacher", "name teacherId")
                .populate("assistantTeacher", "name teacherId")
                .populate("assignments.student", "name studentId")
                .sort({ day: 1, startTime: 1 });

            const periods = schedules.map(schedule => {

                const assignment = schedule.assignments.find(a =>
                    a.student &&
                    a.student._id.toString() === studentId
                );

                if (!assignment) return null;

                return {
                    scheduleId: schedule._id,

                    teacher: schedule.teacher?.name || "Not assigned",

                    assistantTeacher:
                        schedule.assistantTeacher?.name || "Not assigned",

                    className: schedule.className,

                    day: schedule.day,

                    startTime: schedule.startTime,

                    endTime: schedule.endTime,

                    subjects: assignment.subjects || [],

                    languages: assignment.languages || [],

                    eca: assignment.eca || []
                };

            }).filter(Boolean);

            return res.json({
                success: true,
                student: student.name,
                totalPeriods: periods.length,
                periods
            });

        } catch (error) {
            console.error("STUDENT ASSIGNED PERIODS ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load student periods"
            });
        }
    }
);


/* ==========================================
   REMOVE ONE STUDENT FROM A SCHEDULE
   DOES NOT DELETE THE WHOLE TEACHER CLASS
========================================== */

router.delete(
    "/student-period/:scheduleId/:studentId",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { scheduleId, studentId } = req.params;

            if (
                !mongoose.isValidObjectId(scheduleId) ||
                !mongoose.isValidObjectId(studentId)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid ID"
                });
            }

            const schedule = await TeacherStudentSchedule.findOne({
                _id: scheduleId,
                "assignments.student": studentId
            });

            if (!schedule) {
                return res.status(404).json({
                    success: false,
                    message: "Student assignment not found"
                });
            }

            schedule.assignments = schedule.assignments.filter(
                a => a.student.toString() !== studentId
            );

            await schedule.save();

            // Keep legacy period records synchronized.
            await syncLegacyPeriodAssignments(schedule);

            return res.json({
                success: true,
                message: "Student removed from this period"
            });

        } catch (error) {
            console.error("REMOVE STUDENT PERIOD ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to remove student from period"
            });
        }
    }
);



router.get("/period/:id", protect, authorize("founder"), async (req, res) => {
    try {
        const schedule = await TeacherStudentSchedule.findById(req.params.id).populate("teacher", "name subject").populate("assignments.student", "name studentId");
        if (!schedule) return res.status(404).json({ message: "Schedule not found" });
        const assignments = schedule.assignments || [];
        res.json({ schedule, assignments });
    } catch (error) { console.error(error); res.status(500).json({ message: "Server Error" }); }
});

router.put("/update-schedule/:id", protect, authorize("founder"), async (req, res) => {
    try {
        const schedule = await TeacherStudentSchedule.findById(req.params.id);
        if (!schedule) return res.status(404).json({ success: false, message: "Schedule not found" });
        if (req.body.teacher || req.body.teacherId) schedule.teacher = req.body.teacher || req.body.teacherId;
        if (Object.prototype.hasOwnProperty.call(req.body, "assistantTeacher")) schedule.assistantTeacher = req.body.assistantTeacher || null;
        for (const key of ["day", "className", "startTime", "endTime"]) if (Object.prototype.hasOwnProperty.call(req.body, key)) schedule[key] = req.body[key];
        for (const key of ["subject", "eca", "language"]) if (Object.prototype.hasOwnProperty.call(req.body, key)) schedule[key] = Array.isArray(req.body[key]) ? req.body[key] : (req.body[key] ? [req.body[key]] : []);
        if (Object.prototype.hasOwnProperty.call(req.body, "assignments")) {
    schedule.assignments = normalizeScheduleAssignments(req.body.assignments, {
        subject: schedule.subject || [],
        language: schedule.language || [],
        eca: schedule.eca || []
    });
}

const clashResult = await findTeacherScheduleClash({
    teacher: schedule.teacher,
    day: schedule.day,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    excludeId: schedule._id
});

if (clashResult?.invalid) {
    return res.status(400).json({
        success: false,
        message: clashResult.message
    });
}

if (clashResult?.clash) {
    return res.status(409).json({
        success: false,
        clash: true,
        message: clashResult.message
    });
}
        await schedule.save();
        
        const updated = await TeacherStudentSchedule.findById(schedule._id).populate("teacher", "name subject teacherId").populate("assignments.student", "name studentId");
        res.json({ success: true, message: "Schedule updated successfully", data: updated });
    } catch (error) { console.error(error); res.status(500).json({ success: false, message: error.message }); }
});

/* ================= TODAY CLASSES ================= */

router.get("/today-classes", protect, authorize("founder"), async (req,res)=>{
    try{
        const today = new Date();

        const start = new Date(today.setHours(0,0,0,0));
        const end = new Date(today.setHours(23,59,59,999));

        const sessions = await TeacherSession.find({
            date:{ $gte:start,$lte:end }
        }).populate("teacher","name subject");

        res.json({ sessions });

    }catch(err){
        res.status(500).json({message:"Server error"});
    }
});

/* ================= LIVE CLASSES ================= */

router.get("/live-classes", protect, authorize("founder"), async (req,res)=>{
    try{
        const now = new Date();

        const sessions = await TeacherSession.find()
        .populate("teacher","name subject");

        const liveClasses = sessions.filter(s=>{
            const [sh,sm] = s.startTime.split(":");
            const [eh,em] = s.endTime.split(":");

            const start = new Date(s.date);
            start.setHours(sh,sm,0);

            const end = new Date(s.date);
            end.setHours(eh,em,0);

            return now >= start && now <= end;
        });

        res.json({ liveClasses });

    }catch(err){
        res.status(500).json({message:"Server error"});
    }
});

/* ================= SUBJECT ================= */

router.post("/add-subject", async (req,res)=>{
    const subject = new Subject({ name:req.body.name });
    await subject.save();
    res.json({ message:"Subject added" });
});

router.get("/subjects", async (req,res)=>{
    const subjects = await Subject.find();
    res.json({ subjects });
});

router.delete("/subject/:id", async (req,res)=>{
    await Subject.findByIdAndDelete(req.params.id);
    res.json({ message:"Deleted" });
});

/* ================= CATEGORY ================= */

router.post("/add-category", async(req,res)=>{
    const newCategory = new Category(req.body);
    await newCategory.save();
    res.json({message:"Added successfully"});
});

router.get("/categories/:type", async(req,res)=>{
    const data = await Category.find({type:req.params.type});
    res.json({data});
});

router.delete("/category/:id", async(req,res)=>{
    await Category.findByIdAndDelete(req.params.id);
    res.json({message:"Deleted"});
});


/* ==========================================
   FOUNDER - UPDATE TEACHER UPI DETAILS
========================================== */

router.put(
    "/teacher/:id/upi-details",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { upiId, upiName } = req.body;

            const teacher = await User.findOne({
                _id: req.params.id,
                role: "teacher"
            });

            if (!teacher) {
                return res.status(404).json({
                    success: false,
                    message: "Teacher not found."
                });
            }

            const cleanUpiId = String(upiId || "")
                .trim()
                .toLowerCase();

            const cleanUpiName = String(upiName || "")
                .trim();

            // Allow clearing UPI details
            if (cleanUpiId && !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(cleanUpiId)) {
                return res.status(400).json({
                    success: false,
                    message: "Please enter a valid UPI ID."
                });
            }

            if (cleanUpiId && !cleanUpiName) {
                return res.status(400).json({
                    success: false,
                    message: "UPI account holder name is required."
                });
            }

            const changed = teacher.upiId !== cleanUpiId;

            teacher.upiId = cleanUpiId;
            teacher.upiName = cleanUpiName;

            // Changing UPI ID resets verification
            if (changed) {
                teacher.upiVerified = false;
            }

            teacher.upiUpdatedAt = cleanUpiId
                ? new Date()
                : null;

            await teacher.save();

            return res.json({
                success: true,
                message: "Teacher UPI details updated successfully.",
                teacher: {
                    id: teacher._id,
                    teacherId: teacher.teacherId,
                    name: teacher.name,
                    upiId: teacher.upiId,
                    upiName: teacher.upiName,
                    upiVerified: teacher.upiVerified,
                    upiUpdatedAt: teacher.upiUpdatedAt
                }
            });

        } catch (error) {
            console.error("UPDATE TEACHER UPI ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to update teacher UPI details."
            });
        }
    }
);



router.get("/teacher/:id", async (req,res)=>{
    try{

        const teacher = await User.findById(req.params.id);

        if(!teacher){
            return res.status(404).json({message:"Teacher not found"});
        }

        res.json({ teacher });

    }catch(error){
        res.status(500).json({message:"Server error"});
    }
});


router.put("/update-teacher/:id", async (req,res)=>{
    try{

        const updatedTeacher = await User.findByIdAndUpdate(
            req.params.id,
            req.body,
            { new:true }
        );

        if(!updatedTeacher){
            return res.status(404).json({message:"Teacher not found"});
        }

        res.json({ message:"Teacher updated successfully", teacher: updatedTeacher });

    }catch(error){
        console.log(error);
        res.status(500).json({message:"Server error"});
    }
});


router.get("/teacher-schedule/:teacherId", async (req, res) => {
    try {

        const schedules = await TeacherStudentSchedule.find({ teacher: req.params.teacherId });

        res.json({ schedule: schedules });

    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Server error" });
    }
});



router.post("/get-period-assignments", async (req, res) => {
    try {
        const { scheduleId, teacherId, className, subject, day, startTime } = req.body;
        if (scheduleId) {
            const schedule = await TeacherSchedule.findById(scheduleId).populate("assignments.student", "name studentId");
            if (schedule) return res.json({ assignments: (schedule.assignments || []).map(a => ({ student: a.student, subjects: a.subjects || [], languages: a.languages || [], eca: a.eca || [] })) });
        }
        const data = await PeriodAssignment.find({ teacher: teacherId, className, subject, day, startTime: { $regex: "^" + String(startTime || "").trim() } }).populate("assignments.student", "name studentId");
        const assignments = [];
        data.forEach(period => (period.assignments || []).forEach(a => assignments.push({ student: a.student, subjects: a.subjects || [], languages: a.languages || [], eca: a.eca || [] })));
        res.json({ assignments });
    } catch (err) { console.error(err); res.status(500).json({ success: false, message: err.message }); }
});

router.post("/assign-period", async (req, res) => {
    try {
        const { scheduleId, teacherScheduleId, teacherId, className, subject, day, startTime, endTime, students } = req.body;
        const id = scheduleId || teacherScheduleId;
        if (id) {
            const schedule = await TeacherStudentSchedule.findById(id);
            if (!schedule) return res.status(404).json({ success: false, message: "Schedule not found" });
            schedule.assignments = normalizeScheduleAssignments(students || [], {
    subject: schedule.subject || [],
    language: schedule.language || [],
    eca: schedule.eca || []
});
            await schedule.save();
            
            return res.json({ success: true, assignments: schedule.assignments, scheduleId: schedule._id });
        }
        // Backward-compatible path for the older student-assignment page.
        await PeriodAssignment.deleteMany({ teacher: teacherId, className, subject, day, startTime, endTime, teacherSchedule: null });
        const period = await PeriodAssignment.create({ teacher: teacherId, className, subject, day, startTime, endTime, assignments: (students || []).map(a => ({ student: a.studentId || a.student, subjects: a.subjects || [], languages: a.languages || [], eca: a.eca || [] })) });
        res.json({ success: true, assignments: period.assignments, periodId: period._id });
    } catch (err) { console.error(err); res.status(500).json({ success: false, message: err.message }); }
});

router.delete(
    "/delete-schedule/:id",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            // =====================================================
            // 1. FIND THE TEACHER SCHEDULE FIRST
            // =====================================================

            const schedule =
    await TeacherStudentSchedule.findById(
        req.params.id
    );


            // =====================================================
            // 2. CHECK SCHEDULE EXISTS
            // =====================================================

            if (!schedule) {

                return res.status(404).json({

                    message:
                        "Schedule not found"

                });

            }


            // =====================================================
            // 3. DELETE THE TEACHER SCHEDULE
            // =====================================================

            await TeacherStudentSchedule.findByIdAndDelete(
    req.params.id
);


           // =====================================================
// 4. DELETE ALL MATCHING PERIOD ASSIGNMENTS
// =====================================================

const deletedBySchedule = await PeriodAssignment.deleteMany({ teacherSchedule: schedule._id });
const deletedLegacy = await PeriodAssignment.deleteMany({
    teacher: schedule.teacher, className: schedule.className, day: schedule.day,
    startTime: schedule.startTime, endTime: schedule.endTime, teacherSchedule: null
});
const deletedPeriods = { deletedCount: (deletedBySchedule.deletedCount || 0) + (deletedLegacy.deletedCount || 0) };

console.log("Period assignments deleted:", deletedPeriods.deletedCount);


            // =====================================================
            // 5. LOG WHAT WAS DELETED
            // =====================================================

            console.log(
                "=========================================="
            );

            console.log(
                "SCHEDULE DELETED"
            );

            console.log(
                "Teacher:",
                schedule.teacher
            );

            console.log(
                "Class:",
                schedule.className
            );

            console.log(
                "Subject:",
                schedule.subject
            );

            console.log(
                "Day:",
                schedule.day
            );

            console.log(
                "Time:",
                schedule.startTime,
                "-",
                schedule.endTime
            );

            console.log(
                "PeriodAssignments deleted:",
                deletedPeriods.deletedCount
            );

            console.log(
                "=========================================="
            );


            // =====================================================
            // 6. SEND SUCCESS RESPONSE
            // =====================================================

            res.json({

                success: true,

                message:
                    "Schedule and related period deleted successfully",

                deletedPeriods:
                    deletedPeriods.deletedCount

            });


        } catch (error) {

            console.log(
                "DELETE SCHEDULE ERROR:",
                error
            );

            res.status(500).json({

                success: false,

                message:
                    "Server error"

            });

        }

    }
);



router.get(
    "/preview-orphan-periods",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const periods = await PeriodAssignment.find().lean();
            const orphanPeriods = [];

            for (const period of periods) {
                // Look for a current schedule for this teacher,
                // class, day and time.
                const currentSchedule = await TeacherSchedule.findOne({
                    teacher: period.teacher,
                    className: period.className,
                    day: period.day,
                    startTime: period.startTime,
                    endTime: period.endTime
                }).lean();

                if (!currentSchedule) {
                    orphanPeriods.push({
                        periodId: period._id,
                        teacher: period.teacher,
                        className: period.className,
                        subject: period.subject,
                        day: period.day,
                        startTime: period.startTime,
                        endTime: period.endTime
                    });
                }
            }

            return res.json({
                count: orphanPeriods.length,
                message: "Review these records before deleting them.",
                data: orphanPeriods
            });
        } catch (error) {
            console.error("Orphan period preview error:", error);
            return res.status(500).json({
                message: "Could not preview old period assignments."
            });
        }
    }
);








router.delete(
    "/cleanup-orphan-periods",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            // Recheck every candidate before deleting anything.
            const periods = await PeriodAssignment.find().lean();
            const idsToDelete = [];

            for (const period of periods) {
                const currentSchedule = await TeacherSchedule.findOne({
                    teacher: period.teacher,
                    className: period.className,
                    day: period.day,
                    startTime: period.startTime,
                    endTime: period.endTime
                }).lean();

                if (!currentSchedule) {
                    idsToDelete.push(period._id);
                }
            }

            // Delete only the records that still have no matching schedule.
            const result = await PeriodAssignment.deleteMany({
                _id: { $in: idsToDelete }
            });

            return res.json({
                message: "Orphan period cleanup completed.",
                deletedCount: result.deletedCount
            });
        } catch (error) {
            console.error("Orphan cleanup error:", error);
            return res.status(500).json({
                message: "Could not clean up orphan periods."
            });
        }
    }
);


router.get("/compensation-report", async (req,res)=>{
    try{

        const StudentCompensation = require("../models/StudentCompensation");

        const data = await StudentCompensation.find()
        .populate("student","name")
        .populate("teacher","name");

        res.json({ data });

    }catch(err){
        res.status(500).json({ message:"Error" });
    }
});


/* ================= ADMISSION FORM ================= */
// ✅ GET ALL ADMISSIONS
router.get("/admissions", async (req, res) => {
    try {
        const data = await Admission.find().sort({ createdAt: -1 });
        res.json({ admissions: data });
    } catch (error) {
        res.status(500).json({ message: "Error fetching admissions" });
    }
});

// =================================================
// APPROVE ADMISSION → CREATE STUDENT ACCOUNT
// =================================================

router.post("/admission/:id/approve", async (req, res) => {

    try {

        const admission = await Admission.findById(req.params.id);

        if (!admission) {
            return res.status(404).json({
                success: false,
                message: "Admission not found"
            });
        }

        // Prevent duplicate approval
        if (admission.approved) {
            return res.status(400).json({
                success: false,
                message: "This admission has already been approved"
            });
        }

        // Check for existing student using mobile
        const existingStudent = await User.findOne({
            role: "student",
            mobile: admission.mobile
        });

        if (existingStudent) {
            return res.status(400).json({
                success: false,
                message: "A student account already exists with this mobile number"
            });
        }

        // Generate sequential Student ID
const studentId = await getNextStudentId();


        // Generate unique login email
        const cleanName = (admission.studentName || "student")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");

        const loginEmail = `${cleanName}.${studentId.replace("GPA-", "")}@student.com`;

        // Check email uniqueness
        const emailExists = await User.findOne({
            email: loginEmail
        });

        if (emailExists) {
            return res.status(409).json({
                success: false,
                message: "Generated login email already exists. Please retry."
            });
        }

        // Generate temporary password
        const crypto = require("crypto");

        const temporaryPassword =
            crypto.randomBytes(6).toString("hex");


        // Create student account
        const student = new User({

            name: admission.studentName,

            email: loginEmail,

password: temporaryPassword,

loginEmail: loginEmail,
loginPassword: temporaryPassword,

monthlyFee: Number(admission.totalAmount) || 0,

role: "student",

studentId: studentId,

            accountType: "academy",

            mustChangePassword: true,

            grade: admission.grade || "",

            board: admission.board || "",

            subject: admission.subjects || [],

            mobile: admission.mobile || "",

            whatsapp: admission.parentWhatsapp || admission.mobile || "",

            address: admission.address || "",

            parentName: admission.parentName || "",

            studentDOB: admission.studentDOB || "",

            parentMobile: admission.parentMobile || "",

            parentWhatsapp: admission.parentWhatsapp || "",

            parentEmail: admission.parentEmail || "",

            courses: admission.courses || [],

            selectedPlan: admission.selectedPlan || "",

            totalAmount: admission.totalAmount || "",

            utr: admission.utr || ""

        });


        // Save student (password is automatically hashed)
        await student.save();

        // ================================================
// GENERATE STUDENT CREDENTIAL PDF & SEND WHATSAPP
// ================================================

let whatsappPDFResult = null;

try {

    const pdfBuffer = await generateAdmissionCredentialPdf({
    name: student.name,
    studentId: student.studentId,
    email: student.email,
    temporaryPassword: temporaryPassword,
    grade: student.grade,
    board: student.board
});

    let parentPhone = admission.parentWhatsapp ||
                      admission.parentMobile ||
                      admission.mobile ||
                      "";

    parentPhone = String(parentPhone).replace(/\D/g, "");

    if (parentPhone.length === 10) {
        parentPhone = "91" + parentPhone;
    } else if (parentPhone.startsWith("0") && parentPhone.length === 11) {
        parentPhone = "91" + parentPhone.substring(1);
    }

    if (parentPhone) {

        whatsappPDFResult = await sendAdmissionAccountPDF(
    parentPhone,
    pdfBuffer,
    `${student.studentId}_login_credentials.pdf`,
    student.name
);

    }

    console.log("Admission credentials PDF WhatsApp:", whatsappPDFResult?.success);

} catch (whatsappError) {

    console.error(
        "Admission PDF WhatsApp failed:",
        whatsappError.response?.data || whatsappError.message
    );

}


        // Mark admission as approved
        admission.approved = true;

        admission.approvedAt = new Date();

        admission.createdStudentId = student._id;

        await admission.save();


        // Return credentials to Founder page
        res.status(200).json({

            success: true,

            message: "Admission approved successfully",

            student: {

                name: student.name,

                studentId: student.studentId,

                email: student.email,

                temporaryPassword: temporaryPassword

            }

        });

    } catch (error) {

        console.error("Admission approval error:", error);

        res.status(500).json({

            success: false,

            message: "Error approving admission"

        });

    }

});

// DELETE ADMISSION
router.delete("/admission/:id", async (req, res) => {
  try {
    await Admission.findByIdAndDelete(req.params.id);
    res.json({ message: "Deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Error deleting" });
  }
});



const path = require("path");
const stream = require("stream");
const { google } = require("googleapis");


const upload = multer({
    storage: multer.memoryStorage()
});

const oauth2Client =
new google.auth.OAuth2(

process.env.GOOGLE_CLIENT_ID,

process.env.GOOGLE_CLIENT_SECRET,

process.env.GOOGLE_REDIRECT_URI

);

oauth2Client.setCredentials({

refresh_token:
process.env.GOOGLE_REFRESH_TOKEN

});

const drive =
google.drive({

version:"v3",

auth:oauth2Client

});

// ✅ TEACHER APPLICATION API
async function getNextApplicationId(){

    const today = new Date();

    const yyyy = today.getFullYear();

    const mm = String(today.getMonth()+1).padStart(2,"0");

    const dd = String(today.getDate()).padStart(2,"0");

    const datePart = `${yyyy}${mm}${dd}`;

    const counterId =
    `teacherApplication-${datePart}`;

    const counter =
    await Counter.findByIdAndUpdate(

        counterId,

        {
            $inc:{
                sequenceValue:1
            }
        },

        {
            new:true,
            upsert:true
        }

    );

   return `GPA-FA-${datePart}-${String(counter.sequenceValue).padStart(4, "0")}`;

}

router.post("/teacher-application", upload.single("resume"), async (req, res) => {

    try {

        const applicationId = await getNextApplicationId();

       
        if (!req.file) {

            return res.status(400).json({
                success: false,
                message: "Resume is required"
            });

        }

        // Upload Resume to AWS S3
        const result = await uploadFile(
    req.file,
    "teacher-resumes"
);

        const data = {

            applicationId,

            teacherName: req.body.teacherName,

            whatsapp: req.body.whatsapp,

            mobile: req.body.mobile,

            email: req.body.email,

            education: req.body.education,

            experience: req.body.experience,

            presentJob: req.body.presentJob,

            timing: req.body.timing,

            resumeUrl: result.Location,

            resumeKey: result.Key,

            subjects: JSON.parse(req.body.subjects || "[]"),

            skills: JSON.parse(req.body.skills || "[]"),

            languages: JSON.parse(req.body.languages || "[]"),

            agreementAccepted: true,

agreementAcceptedOn: new Date(),

agreementVersion: "v1.0",

agreementAcceptedStatement:
"I have read, understood and agree to the Freelance Educator Terms & Conditions.",

agreementContent:facultyAgreement

        };

        console.log("Generated Application ID:", applicationId);
console.log(data);

console.log("================================");
console.log("DATA TO SAVE");
console.log(data);
console.log("================================");

        const application = await TeacherApplication.create(data);

// Send response immediately
res.json({
    success: true,
    message: "Teacher Application Submitted Successfully"
});

// Send Email in Background
sendFacultyApplicationEmail(application)
.then(() => {

    console.log("====================================");
    console.log("Faculty Application Emails Sent");
    console.log("Teacher :", application.email);
    console.log("Founder :", process.env.FOUNDER_EMAIL);
    console.log("====================================");

})
.catch((error) => {

    console.log("====================================");
    console.log("Faculty Email Sending Failed");
    console.log(error);
    console.log("====================================");

});

// ============================
// WhatsApp to Teacher
// ============================

sendWhatsApp(
    application.mobile,
    application,
    "teacher"
)
.then(() => {

    console.log("Teacher WhatsApp Sent");

})
.catch((error) => {

    console.log("Teacher WhatsApp Error");
    console.log(error);

});

// ============================
// WhatsApp to Founder
// ============================

sendWhatsApp(
    process.env.FOUNDER_MOBILE,
    application,
    "founder"
)
.then(() => {

    console.log("Founder WhatsApp Sent");

})
.catch((error) => {

    console.log("Founder WhatsApp Error");
    console.log(error);

});
    } catch (err) {

        console.log(err);

        res.status(500).json({
            success: false,
            message: err.message
        });

    }

});
// ✅ GET ALL TEACHER APPLICATIONS
router.get("/teacher-applications", async (req, res) => {
    try {
        const data = await TeacherApplication.find().sort({ createdAt: -1 });
        res.json({ applications: data });
    } catch (error) {
        res.status(500).json({ message: "Error fetching applications" });
    }
});

// ✅ DELETE TEACHER APPLICATION
router.delete("/teacher-application/:id", async (req, res) => {
    try {
        await TeacherApplication.findByIdAndDelete(req.params.id);
        res.json({ message: "Deleted successfully" });
    } catch (error) {
        res.status(500).json({ message: "Error deleting application" });
    }
});
router.delete("/delete-teacher/:id", async (req,res)=>{
    try{

        const User = require("../models/User");

        const teacher = await User.findByIdAndDelete(req.params.id);

        if(!teacher){
            return res.status(404).json({ message:"Teacher not found ❌" });
        }

        res.json({ message:"Teacher deleted ✅" });

    }catch(err){
        res.status(500).json({ message:"Server error ❌" });
    }
});

/* ================= ENQUIRIES ================= */

// GET ENQUIRIES
router.get("/enquiries", async (req, res) => {

    try {

        const enquiries =
            await AdmissionEnquiry.find()
            .sort({ createdAt: -1 });

        res.json({
            enquiries
        });

    } catch (error) {

        res.status(500).json({
            message: "Error fetching enquiries"
        });

    }

});

// APPROVE ENQUIRY AND CREATE PARENT ADMISSION LOGIN
router.post("/enquiry/:id/approve", async (req, res) => {

    let createdAccount = null;

    try {

        const enquiry = await AdmissionEnquiry.findById(
            req.params.id
        );

        if (!enquiry) {
            return res.status(404).json({
                success: false,
                message: "Enquiry not found"
            });
        }

        if (enquiry.status === "Approved" || enquiry.admissionAccount) {
            return res.status(409).json({
                success: false,
                message: "This enquiry has already been approved"
            });
        }

        // Generate a unique sequential login ID
        let number = await AdmissionAccount.countDocuments() + 1;
        let loginId = "";

        while (true) {

            loginId = "GPA-ENQ-" + String(number).padStart(4, "0");

            const existing = await AdmissionAccount.findOne({
                loginId
            });

            if (!existing) break;

            number++;
        }

        // Generate a temporary password
        const temporaryPassword =
            crypto.randomBytes(6).toString("hex");

        // Store only the hashed password
        const hashedPassword = await bcrypt.hash(
            temporaryPassword,
            10
        );

        // Create parent admission account
        createdAccount = await AdmissionAccount.create({

            parentName: enquiry.parentName || "Parent",

            loginId,

            password: hashedPassword,

            enquiry: enquiry._id,

            mustChangePassword: true

        });

        // Link the enquiry to the new account
        enquiry.status = "Approved";
        enquiry.admissionAccount = createdAccount._id;
        enquiry.approvedAt = new Date();

        await enquiry.save();

        // Show credentials to Founder only once
        return res.json({

            success: true,

            message: "Enquiry approved successfully",

            credentials: {
                loginId,
                password: temporaryPassword
            },

            parentName: enquiry.parentName,
            studentName: enquiry.studentName

        });

    } catch (error) {

        console.error("Enquiry approval error:", error);

        // Remove the newly created account if linking failed
        if (createdAccount) {
            try {
                await AdmissionAccount.findByIdAndDelete(
                    createdAccount._id
                );
            } catch (cleanupError) {
                console.error(
                    "Account cleanup error:",
                    cleanupError
                );
            }
        }

        return res.status(500).json({
            success: false,
            message: "Unable to approve enquiry"
        });

    }

});

// DELETE ENQUIRY
router.delete("/enquiry/:id", async (req, res) => {

    try {

        await AdmissionEnquiry.findByIdAndDelete(
            req.params.id
        );

        res.json({
            message: "Deleted successfully"
        });

    } catch (error) {

        res.status(500).json({
            message: "Error deleting enquiry"
        });

    }

});

/*======================================================
            UPLOAD PERIOD CHAPTER
======================================================*/

/*======================================================
            UPLOAD PERIOD CHAPTER
======================================================*/

router.post(
"/period/upload",
upload.single("document"),

async(req,res)=>{

try{

if(!req.file){

return res.status(400).json({

success:false,

message:"No document selected"

});

}

const bufferStream =
new stream.PassThrough();

bufferStream.end(req.file.buffer);

const response =
await drive.files.create({

requestBody:{

name:req.file.originalname,

parents:[
"1QoEa2AhLOfNHcVVsJu6xVesGI4foJ_9m"
]

},

media:{

mimeType:req.file.mimetype,

body:bufferStream

},

fields:"id",

supportsAllDrives:true

});

const fileId =
response.data.id;

await drive.permissions.create({

fileId,

requestBody:{

role:"reader",

type:"anyone"

}

});

const driveLink =
`https://drive.google.com/file/d/${fileId}/view`;

const chapter =
new PeriodChapter({

periodId:req.body.periodId,

teacherId:req.body.teacherId,

teacherName:req.body.teacherName,

className:req.body.className,

subject:req.body.subject,

day:req.body.day,

startTime:req.body.startTime,

endTime:req.body.endTime,

chapterNo:req.body.chapterNo,

chapterName:req.body.chapterName,

topicName:req.body.topicName,

documentName:req.file.originalname,

driveFileId:fileId,

driveLink

});

await chapter.save();

res.json({

success:true,

chapter

});

}catch(err){

console.log("PERIOD UPLOAD ERROR");

console.log(
err.response?.data || err
);

res.status(500).json({

success:false,

message:err.message,

error:
err.response?.data || err

});

}

});

router.get("/period/chapters/:periodId", async (req,res)=>{

try{

const chapters =
await PeriodChapter.find({

periodId:req.params.periodId

}).sort({

uploadDate:-1

});

res.json({

success:true,

chapters

});

}catch(err){

res.status(500).json({

success:false,

message:err.message

});

}

});

/*======================================================
            GET SINGLE CHAPTER
======================================================*/

router.get(
"/period/chapter/:id",

async(req,res)=>{

try{

const chapter =
await PeriodChapter.findById(
req.params.id
);

if(!chapter){

return res.status(404).json({

success:false,

message:"Chapter not found"

});

}

res.json({

success:true,

chapter

});

}catch(err){

res.status(500).json({

success:false,

message:err.message

});

}

});

router.put(
    "/teacher/:id/menu-permissions",
    founderController.updateTeacherMenuPermissions
);

router.put(
    "/teacher/:id/toggle-screen-share",
    founderController.toggleScreenShare
);
/* =========================================================
   FOUNDER - TEACHER LEAVE REQUESTS
   ========================================================= */

router.get(
    "/teacher-leaves",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const leaves =
                await TeacherLeave.find({})
                .populate(
                    "teacher",
                    "name email"
                )
                .populate(
                    "periodAssignment",
                    "className subject day startTime endTime"
                )
                .sort({
                    status: 1,
                    date: 1,
                    createdAt: -1
                });

            res.json({

                success: true,

                data: leaves

            });

        } catch (err) {

            console.error(
                "FOUNDER TEACHER LEAVES ERROR:",
                err
            );

            res.status(500).json({

                success: false,

                message:
                    "Unable to load teacher leave requests."

            });

        }

    }
);

/* =========================================================
   FOUNDER - APPROVE TEACHER LEAVE
   ========================================================= */

router.put(
    "/teacher-leaves/:id/approve",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const leave =
                await TeacherLeave.findById(
                    req.params.id
                );

            if (!leave) {

                return res.status(404).json({

                    success: false,

                    message:
                        "Leave request not found."

                });

            }


            if (
                leave.status !== "Pending"
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Only pending leave requests can be approved."

                });

            }


            leave.status =
                "Approved";

            leave.approvedBy =
                req.user.id;

            leave.approvedAt =
                new Date();

            leave.rejectedBy =
                null;

            leave.rejectedAt =
                null;

            leave.founderComment =
                req.body.comment || "";


            await leave.save();

            /* =====================================================
   AUTOMATIC DAILY CLASS REGISTER FOR APPROVED LEAVE
   ===================================================== */

const period =
    await TeacherStudentSchedule.findById(
        leave.periodAssignment
    );


if(!period){

    return res.status(500).json({

        success: false,

        message:
            "Leave approved, but the assigned period was not found."

    });

}


/* =====================================================
   PREVENT DUPLICATE DAILY REGISTER
   ===================================================== */

const existingRegister =
    await DailyClassRegister.findOne({

        teacher:
            leave.teacher,

        periodAssignment:
            leave.periodAssignment,

        date:
            leave.date

    });


/* =====================================================
   CREATE ONLY IF NOT ALREADY CREATED
   ===================================================== */

if(!existingRegister){

    await DailyClassRegister.create({

        teacher:
            leave.teacher,

        periodAssignment:
            leave.periodAssignment,

        date:
            leave.date,

        className:
            period.className,

        subject: [
    ...(period.subject || []),
    ...(period.language || []),
    ...(period.eca || [])
].join(", "),

        scheduledStartTime:
            period.startTime,

        scheduledEndTime:
            period.endTime,

        actualStartTime:
            "",

        actualEndTime:
            "",

        teacherStatus:
            "Absent",

        topicCovered:
            "",

        students:
            []

    });

}


            res.json({

                success: true,

                message:
                    "Teacher leave approved successfully.",

                data:
                    leave

            });

        } catch (err) {

            console.error(
                "APPROVE TEACHER LEAVE ERROR:",
                err
            );

            res.status(500).json({

                success: false,

                message:
                    "Unable to approve teacher leave."

            });

        }

    }
);

/* =========================================================
   FOUNDER - REJECT TEACHER LEAVE
   ========================================================= */

router.put(
    "/teacher-leaves/:id/reject",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const leave =
                await TeacherLeave.findById(
                    req.params.id
                );

            if (!leave) {

                return res.status(404).json({

                    success: false,

                    message:
                        "Leave request not found."

                });

            }


            if (
                leave.status !== "Pending"
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Only pending leave requests can be rejected."

                });

            }


            leave.status =
                "Rejected";

            leave.rejectedBy =
                req.user.id;

            leave.rejectedAt =
                new Date();

            leave.approvedBy =
                null;

            leave.approvedAt =
                null;

            leave.founderComment =
                req.body.comment || "";


            await leave.save();


            res.json({

                success: true,

                message:
                    "Teacher leave rejected.",

                data:
                    leave

            });

        } catch (err) {

            console.error(
                "REJECT TEACHER LEAVE ERROR:",
                err
            );

            res.status(500).json({

                success: false,

                message:
                    "Unable to reject teacher leave."

            });

        }

    }
);

/* =========================================================
   SEND STUDENT LOGIN DETAILS TO PARENT VIA WHATSAPP
========================================================= */
router.post(
    "/send-student-whatsapp/:studentId",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const student = await User.findOne({
                _id: req.params.studentId,
                role: "student"
            });

            if (!student) {

                return res.status(404).json({
                    success: false,
                    message: "Student not found."
                });

            }


            /* ===============================
               PARENT WHATSAPP NUMBER
            =============================== */

            const parentPhone =
                student.whatsapp ||
                student.mobile;


            if (!parentPhone) {

                return res.status(400).json({
                    success: false,
                    message:
                        "Parent WhatsApp number is not available."
                });

            }


            /* ===============================
               GET VALUES FROM DATABASE
            =============================== */

            const studentName =
                student.name || "Not Available";

            const studentId =
                student.studentId || "Not Available";

            const loginId =
                student.loginEmail ||
                student.email ||
                "Not Available";

            const password =
                student.loginPassword ||
                "Not Available";


            /* ===============================
   SEND STUDENT ACCOUNT TEMPLATE
=============================== */

const result =
    await sendStudentAccountWhatsApp(
        parentPhone,
        studentName,
        studentId,
        loginId,
        password
    );


            if (!result.success) {

                return res.status(500).json({
                    success: false,
                    message:
                        "Failed to send WhatsApp message.",
                    error: result.error
                });

            }


            /* ===============================
               SUCCESS
            =============================== */

            return res.status(200).json({

                success: true,

                message:
                    "WhatsApp message sent successfully."

            });


        } catch (error) {

            console.error(
                "SEND STUDENT WHATSAPP ERROR:",
                error
            );

            return res.status(500).json({

                success: false,

                message:
                    "Internal server error."

            });

        }

    }
);

// =====================================================
// TEACHER SALARY PAYMENT
// =====================================================

router.post("/teacher-salary-payment", async (req, res) => {

    try {

        const {
            teacherId,
            feeMonth,
            totalFee,
            documentType
            
        } = req.body;
        


        // ================= VALIDATION =================

        if (!teacherId) {
            return res.status(400).json({
                success: false,
                message: "Teacher ID is required"
            });
        }

        if (!feeMonth) {
            return res.status(400).json({
                success: false,
                message: "Fee month is required"
            });
        }

        if (!documentType) {
            return res.status(400).json({
                success: false,
                message: "Document type is required"
            });
        }


        // ================= FIND TEACHER =================

        const teacher = await User.findOne({
            teacherId: teacherId,
            role: "teacher"
        }).populate(
            "assignedStudents",
            "name studentId"
        );


        if (!teacher) {
            return res.status(404).json({
                success: false,
                message: "Teacher not found"
            });
        }


        // ================= STUDENTS =================

        const students = (teacher.assignedStudents || []).map(student => ({

            student: student._id,

            studentId: student.studentId || "",

            studentName: student.name || ""

        }));


        // ================= RECEIPT NUMBER =================

        const receiptNumber =
            "GPA-" +
            Date.now();


        // ================= SAVE PAYMENT =================

        const payment = new TeacherPayment({

            teacher: teacher._id,

            teacherId: teacher.teacherId,

            teacherName: teacher.name,

            teacherWhatsapp:
                teacher.whatsapp || teacher.mobile || "",

            students: students,

            feeMonth: feeMonth,

            totalFee: Number(totalFee) || 0,

            receiptNumber: receiptNumber,

            documentType: documentType,
            documentUrl: documentUrl,

            description:
                "Academic Service Fee Payment Acknowledgement"

        });


        await payment.save();


// ================= CREATE RECEIPT =================

const receiptBuffer =
    await createTeacherPaymentReceipt(payment);


// ================= SAVE RECEIPT =================

const fs = require("fs");
const path = require("path");

const receiptDirectory =
    path.join(__dirname, "../uploads/teacher-payments");


if (!fs.existsSync(receiptDirectory)) {

    fs.mkdirSync(
        receiptDirectory,
        {
            recursive: true
        }
    );

}


const receiptFileName =
    `${receiptNumber}.pdf`;


const receiptPath =
    path.join(
        receiptDirectory,
        receiptFileName
    );


fs.writeFileSync(
    receiptPath,
    receiptBuffer
);


// ================= DOCUMENT URL =================

const documentUrl =
    `${req.protocol}://${req.get("host")}/uploads/teacher-payments/${receiptFileName}`;


payment.documentUrl =
    documentUrl;


await payment.save();


// ================= SEND RECEIPT TO TEACHER =================

if (teacher.whatsapp || teacher.mobile) {

    const teacherWhatsapp =
        teacher.whatsapp || teacher.mobile;

    await sendWhatsAppDocument(
        teacherWhatsapp,
        documentUrl,
        receiptFileName,
        `Gopes Pinnacle Academy - Academic Service Fee Payment Acknowledgement\n\nTeacher ID: ${teacher.teacherId}\nTeacher Name: ${teacher.name}\nFee Month: ${feeMonth}\nTotal Fee: Rs. ${Number(totalFee || 0).toLocaleString("en-IN")}\n\nPayment Status: PAID`
    );

}


// ================= RESPONSE =================

res.json({

    success: true,

    message:
        "Teacher payment receipt created successfully",

    paymentId:
        payment._id,

    receiptNumber:
        receiptNumber,

    documentUrl:
        documentUrl

});

    }

    catch (error) {

        console.error(
            "Teacher salary payment error:",
            error
        );

        res.status(500).json({

            success: false,

            message:
                "Error saving teacher payment"

        });

    }

});

/* =========================================================
   FOUNDER - DAILY CLASS REGISTER
   ========================================================= */

router.get(
    "/daily-class-register",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const {
                date,
                teacher
            } = req.query;


            /* ================= FILTER ================= */

            const filter = {};


            if (date) {

                const selectedDate =
                    new Date(date);

                if (isNaN(selectedDate.getTime())) {

                    return res.status(400).json({

                        success: false,

                        message:
                            "Invalid date."

                    });

                }


                selectedDate.setHours(
                    0,
                    0,
                    0,
                    0
                );


                const nextDate =
                    new Date(
                        selectedDate
                    );

                nextDate.setDate(
                    nextDate.getDate() + 1
                );


                filter.date = {

                    $gte:
                        selectedDate,

                    $lt:
                        nextDate

                };

            }


            if (teacher) {

                filter.teacher =
                    teacher;

            }


            /* ================= LOAD ================= */

            const registers =
                await DailyClassRegister
                    .find(filter)
                    .populate(
                        "teacher",
                        "name email teacherId"
                    )
                    .populate(
                        "periodAssignment",
                        "className subject day startTime endTime"
                    )
                    .sort({
                        date: -1,
                        scheduledStartTime: 1,
                        createdAt: -1
                    });


            /* ================= RESPONSE ================= */

            res.json({

                success: true,

                count:
                    registers.length,

                data:
                    registers

            });


        } catch (error) {

            console.error(
                "FOUNDER DAILY CLASS REGISTER ERROR:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Unable to load daily class register."

            });

        }

    }
);

/*
=========================================================
FOUNDER - SEND TEACHER SALARY PAYSLIP THROUGH WHATSAPP
Template: teacher_salary_payslip
Header: DOCUMENT
Body variables:
1. Teacher Name
2. Teacher ID
3. Salary Month
4. Salary Amount
=========================================================

ADD THIS IMPORT near the other imports at the top of founderRoutes.js:
const WhatsAppFormData = require("form-data");

INSERT THIS ROUTE before: module.exports = router;
It reuses feeReceiptUpload (already declared in this file).
*/

router.post(
    "/send-teacher-salary-payslip",
    protect,
    authorize("founder"),
    feeReceiptUpload.single("payslip"),
    async (req, res) => {
        try {
            const { teacherId, salaryMonth, salaryAmount } = req.body;

            if (!teacherId || !salaryMonth) {
                return res.status(400).json({
                    success: false,
                    message: "Teacher ID and salary month are required."
                });
            }

            if (
                !req.file ||
                req.file.mimetype !== "application/pdf" ||
                req.file.buffer.subarray(0, 5).toString() !== "%PDF-"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "A valid salary payslip PDF is required."
                });
            }

            const amount = Number(salaryAmount);
            if (!Number.isFinite(amount) || amount < 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid salary amount."
                });
            }

            const teacher = await User.findOne({
                teacherId: String(teacherId).trim(),
                role: "teacher"
            }).select("name teacherId whatsapp mobile");

            if (!teacher) {
                return res.status(404).json({
                    success: false,
                    message: "Teacher not found."
                });
            }

            let phone = String(
                teacher.whatsapp || teacher.mobile || ""
            ).replace(/\D/g, "");

            if (/^[6-9]\d{9}$/.test(phone)) {
                phone = "91" + phone;
            }

            if (!/^\d{11,15}$/.test(phone)) {
                return res.status(400).json({
                    success: false,
                    message: "A valid teacher WhatsApp number is not saved in this teacher profile."
                });
            }

            if (!process.env.PHONE_NUMBER_ID || !process.env.WHATSAPP_TOKEN) {
                return res.status(500).json({
                    success: false,
                    message: "WhatsApp API configuration is missing on the server."
                });
            }

            const safeTeacherId = String(teacher.teacherId)
                .replace(/[^a-zA-Z0-9_-]/g, "_");
            const safeMonth = String(salaryMonth)
                .replace(/[^a-zA-Z0-9_-]/g, "_");
            const filename =
                req.file.originalname ||
                `${safeTeacherId}_Salary_${safeMonth}.pdf`;

            const uploadForm = new WhatsAppFormData();
            uploadForm.append("messaging_product", "whatsapp");
            uploadForm.append("file", req.file.buffer, {
                filename,
                contentType: "application/pdf"
            });

            const uploadResponse = await axios.post(
                `https://graph.facebook.com/v18.0/${process.env.PHONE_NUMBER_ID}/media`,
                uploadForm,
                {
                    headers: {
                        ...uploadForm.getHeaders(),
                        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`
                    },
                    maxBodyLength: Infinity
                }
            );

            const mediaId = uploadResponse.data?.id;
            if (!mediaId) {
                throw new Error("WhatsApp did not return a PDF media ID.");
            }

            const sendResponse = await axios.post(
                `https://graph.facebook.com/v18.0/${process.env.PHONE_NUMBER_ID}/messages`,
                {
                    messaging_product: "whatsapp",
                    to: phone,
                    type: "template",
                    template: {
                        name: "teacher_salary_payslip",
                        language: { code: "en" },
                        components: [
                            {
                                type: "header",
                                parameters: [
                                    {
                                        type: "document",
                                        document: {
                                            id: mediaId,
                                            filename
                                        }
                                    }
                                ]
                            },
                            {
                                type: "body",
                                parameters: [
                                    {
                                        type: "text",
                                        text: String(teacher.name || "Teacher")
                                    },
                                    {
                                        type: "text",
                                        text: String(teacher.teacherId)
                                    },
                                    {
                                        type: "text",
                                        text: String(salaryMonth)
                                    },
                                    {
                                        type: "text",
                                        text: amount.toLocaleString("en-IN")
                                    }
                                ]
                            }
                        ]
                    }
                },
                {
                    headers: {
                        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
                        "Content-Type": "application/json"
                    }
                }
            );

            return res.status(200).json({
                success: true,
                message: "Teacher salary payslip submitted to WhatsApp successfully.",
                teacherId: teacher.teacherId,
                sentTo: phone,
                messageId: sendResponse.data?.messages?.[0]?.id || null,
                sentAt: new Date()
            });

        } catch (error) {
            console.error(
                "TEACHER SALARY PAYSLIP WHATSAPP ERROR:",
                error.response?.data || error.message
            );

            return res.status(500).json({
                success: false,
                message:
                    error.response?.data?.error?.message ||
                    error.message ||
                    "Unable to send teacher salary payslip through WhatsApp."
            });
        }
    }
);

// ==========================================
// MANUAL GOOGLE MEET SESSION GENERATOR
// ==========================================

router.post(
    "/generate-sessions",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const result =
                await generateDailyMeetSessions();

            return res.status(200).json({
                ...result,
                message: result.alreadyRunning
                    ? result.message
                    : "Google Meet session generation completed."
            });

        } catch (error) {
            console.error(
                "FOUNDER MEET GENERATION ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Google Meet generation failed."
            });
        }
    }
);



/* =========================================================
   MISSED CLASS CREDIT - FOUNDER MANAGEMENT
========================================================= */

// GET MISSED CLASSES FOR SELECTED MONTH

router.get(
    "/missed-class-credits",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const month = Number(req.query.month);
            const year = Number(req.query.year);

            if (
                !Number.isInteger(month) ||
                month < 1 || month > 12 ||
                !Number.isInteger(year)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Valid month and year are required."
                });
            }

            const startDate = new Date(year, month - 1, 1);
            const endDate = new Date(year, month, 1);

            const missedRegisters = await DailyClassRegister.find({
                registerType: "Class",
                teacherStatus: "Absent",
                date: {
                    $gte: startDate,
                    $lt: endDate
                },
                periodAssignment: { $ne: null }
            })
            .populate("teacher", "name")
            .populate({
                path: "periodAssignment",
                populate: {
                    path: "assignments.student",
                    select: "name studentId monthlyFee"
                }
            });

            let createdCount = 0;

            for (const register of missedRegisters) {
                const schedule = register.periodAssignment;

                if (!schedule) continue;

                for (const assignment of schedule.assignments || []) {
                    const student = assignment.student;

                    if (!student || !student._id) continue;

                    const result = await MissedClassCredit.updateOne(
                        {
                            student: student._id,
                            dailyClassRegister: register._id
                        },
                        {
                            $setOnInsert: {
                                student: student._id,
                                studentId: student.studentId || "",
                                studentName: student.name || "",
                                teacher: register.teacher._id,
                                teacherName: register.teacher.name || "",
                                dailyClassRegister: register._id,
                                periodAssignment: schedule._id,
                                className: register.className || schedule.className || "",
                                subject: register.subject || "",
                                classDate: register.date,
                                resolution: "Pending"
                            }
                        },
                        { upsert: true }
                    );

                    if (result.upsertedCount) createdCount++;
                }
            }

            const records = await MissedClassCredit.find({
                classDate: {
                    $gte: startDate,
                    $lt: endDate
                }
            }).sort({ classDate: -1, studentName: 1 });

            return res.json({
                success: true,
                createdCount,
                records
            });

        } catch (error) {
            console.error("MISSED CLASS CREDIT ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load missed-class records."
            });
        }
    }
);


// FOUNDER REVIEWS A MISSED CLASS

router.post(
    "/missed-class-credits/review",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const {
                creditId,
                resolution,
                founderComment,
                compensationDate,
                creditMonth,
                creditYear,
                creditAmount
            } = req.body;

            const allowed = [
                "Compensate",
                "CarryForward",
                "FeeCredit"
            ];

            if (!mongoose.Types.ObjectId.isValid(creditId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid missed-class record."
                });
            }

            if (!allowed.includes(resolution)) {
                return res.status(400).json({
                    success: false,
                    message: "Select a valid resolution."
                });
            }

            const record = await MissedClassCredit.findById(creditId);

            if (!record) {
                return res.status(404).json({
                    success: false,
                    message: "Missed-class record not found."
                });
            }

            if (record.creditApplied) {
                return res.status(400).json({
                    success: false,
                    message: "An applied fee credit cannot be changed."
                });
            }

            if (record.resolution !== "Pending") {
                return res.status(400).json({
                    success: false,
                    message: "This missed class has already been reviewed."
                });
            }

            if (
                resolution === "CarryForward" &&
                !compensationDate
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Select the planned compensation date."
                });
            }

            if (resolution === "FeeCredit") {
                const amount = Number(creditAmount);
                const selectedMonth = Number(creditMonth);
                const selectedYear = Number(creditYear);

                if (
                    !Number.isFinite(amount) ||
                    amount <= 0 ||
                    !Number.isInteger(selectedMonth) ||
                    selectedMonth < 1 ||
                    selectedMonth > 12 ||
                    !Number.isInteger(selectedYear)
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Enter a valid credit amount and credit month."
                    });
                }

                record.creditAmount = amount;
                record.creditMonth = selectedMonth;
                record.creditYear = selectedYear;
            } else {
                record.creditAmount = 0;
                record.creditMonth = null;
                record.creditYear = null;
            }

            record.resolution = resolution;
            record.founderComment = founderComment || "";
            record.compensationDate =
                resolution === "CarryForward" && compensationDate
                    ? new Date(compensationDate)
                    : null;

            record.reviewedBy = req.user._id;
            record.reviewedAt = new Date();

            await record.save();

            return res.json({
                success: true,
                message: "Missed class reviewed successfully.",
                record
            });

        } catch (error) {
            console.error("MISSED CLASS REVIEW ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to review missed class."
            });
        }
    }
);


/* =========================================
   FOUNDER MANUAL FEE ADJUSTMENT
========================================= */

router.post(
    "/fee-adjustment",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const {
                studentId,
                month,
                year,
                adjustmentType,
                amount,
                reason
            } = req.body;

            const selectedMonth = Number(month);
            const selectedYear = Number(year);
            const adjustmentAmount = Number(amount);

            if (
                !studentId ||
                !Number.isInteger(selectedMonth) ||
                selectedMonth < 1 ||
                selectedMonth > 12 ||
                !Number.isInteger(selectedYear) ||
                !["Credit", "AdditionalCharge"].includes(adjustmentType) ||
                !Number.isFinite(adjustmentAmount) ||
                adjustmentAmount <= 0 ||
                !reason?.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide valid adjustment details."
                });
            }

            const student = await User.findOne({
                role: "student",
                studentId: String(studentId).trim()
            });

            if (!student) {
                return res.status(404).json({
                    success: false,
                    message: "Student not found."
                });
            }

            const adjustment = await FeeAdjustment.create({
                student: student._id,
                studentId: student.studentId,
                studentName: student.name,
                month: selectedMonth,
                year: selectedYear,
                adjustmentType,
                amount: adjustmentAmount,
                reason: reason.trim(),
                createdBy: req.user._id
            });

            return res.status(201).json({
                success: true,
                message: "Fee adjustment saved successfully.",
                adjustment
            });

        } catch (error) {
            console.error("FEE ADJUSTMENT ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to save fee adjustment."
            });
        }
    }
);

/* =========================================
   GET FOUNDER FEE ADJUSTMENTS
========================================= */

router.get(
    "/fee-adjustments",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const month = Number(req.query.month);
            const year = Number(req.query.year);

            if (
                !Number.isInteger(month) ||
                month < 1 ||
                month > 12 ||
                !Number.isInteger(year)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid month or year."
                });
            }

            const adjustments = await FeeAdjustment.find({
                month,
                year,
                status: "Active"
            }).sort({ createdAt: -1 });

            return res.json({
                success: true,
                adjustments
            });

        } catch (error) {
            console.error("GET FEE ADJUSTMENTS ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to fetch fee adjustments."
            });
        }
    }
);


module.exports = router;