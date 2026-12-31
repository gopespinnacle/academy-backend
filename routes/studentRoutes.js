const express = require("express");
const router = express.Router();
const multer = require("multer");

const storage = multer.diskStorage({
    destination:(req,file,cb)=>{
        cb(null,"uploads/");
    },
    filename:(req,file,cb)=>{
        cb(null,Date.now()+"-"+file.originalname);
    }
});

const upload = multer({storage});
const User = require("../models/User");
const Marks = require("../models/Marks");
const TeacherSession = require("../models/TeacherSession");
const Attendance = require("../models/Attendance");
const Homework = require("../models/Homework");
const StudentAnswer = require("../models/StudentAnswer");
const Assessment = require("../models/Assessment");
const ExamActivity = require("../models/ExamActivity");
const ExamCamera = require("../models/ExamCamera");
const TeacherLeave = require("../models/TeacherLeave");
const PeriodAssignment = require("../models/PeriodAssignment");
const TeacherSchedule = require("../models/TeacherSchedule");
const TeacherStudentSchedule = require("../models/TeacherStudentSchedule");
const mongoose = require("mongoose");

// Compensation class schedules are authored in the academy time zone.
// Convert the stored academy calendar date + wall-clock time to one UTC instant
// so join validation is identical regardless of the Render server/device time zone.
const ACADEMY_TIME_ZONE = "Asia/Kolkata";
const ACADEMY_UTC_OFFSET_MINUTES = 330;

function getAcademyDateParts(dateValue) {
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) {
        throw new Error("Invalid compensation session date");
    }
    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth(),
        day: date.getUTCDate()
    };
}

function getIndiaDateParts(dateValue) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date(dateValue));

    const get = type =>
        parts.find(part => part.type === type)?.value;

    return {
        year: Number(get("year")),
        month: Number(get("month")) - 1,
        day: Number(get("day"))
    };
}

function academyDateTimeToUtc(
    dateValue,
    timeValue,
    useIndiaCalendarDate = false
) {
    const { year, month, day } = useIndiaCalendarDate
        ? getIndiaDateParts(dateValue)
        : getAcademyDateParts(dateValue);

    const match = /^(\d{1,2}):(\d{2})$/.exec(
        String(timeValue || "")
    );

    if (!match) {
        throw new Error("Invalid compensation session time");
    }

    const hour = Number(match[1]);
    const minute = Number(match[2]);

    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        throw new Error("Invalid compensation session time");
    }

    return new Date(
        Date.UTC(year, month, day, hour, minute) -
        ACADEMY_UTC_OFFSET_MINUTES * 60000
    );
}

function getAcademyDayBounds(dateValue) {
    const { year, month, day } = getAcademyDateParts(dateValue);
    const start = new Date(Date.UTC(year, month, day));
    return { start, end: new Date(start.getTime() + 86400000 - 1) };
}


const { protect, authorize } = require("../middleware/authMiddleware");

const {
    sendWhatsAppTemplate
} = require("../services/whatsappService");

const StudentJoinNotification =
    require("../models/StudentJoinNotification");

/* ================= STUDENT RESULTS ================= */

/* ================= STUDENT RESULTS ================= */

router.get(
    "/results",
    protect,
    authorize("student"),
    async (req, res) => {
        try {

            const results = await Marks.find({
                studentId: req.user._id
            })
            .populate("assessmentId")
            .sort({ createdAt: -1 });

            res.json({ results });

        } catch (error) {

            console.error("STUDENT RESULTS ERROR:", error);

            res.status(500).json({
                message: "Error fetching results"
            });

        }
    }
);

/* ================= TODAY SESSIONS ================= */


router.get(
    "/today-sessions",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const studentId = req.user._id;

            // Get today's date in India.
            const parts = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(new Date());

            const values = {};
            parts.forEach(part => {
                values[part.type] = part.value;
            });

            // Convert IST midnight to UTC.
            const start = new Date(
                Date.UTC(
                    Number(values.year),
                    Number(values.month) - 1,
                    Number(values.day)
                ) - 330 * 60 * 1000
            );

            const end = new Date(
                start.getTime() + 86400000 - 1
            );

            // Find sessions assigned to this student today.
            const sessions = await TeacherSession.find({
                date: {
                    $gte: start,
                    $lte: end
                },
                assignedStudents: studentId,
                sessionType: "Regular"
            })
            .populate("teacher", "name subject")
            .lean();

            const now = new Date();

            const safeSessions = sessions.map(session => {
                const expiry = session.meetingExpiresAt
                    ? new Date(session.meetingExpiresAt)
                    : null;

                return {
                    ...session,
                    meetingLink:
                        expiry && now < expiry
                            ? session.meetingLink
                            : ""
                };
            });

            console.log(
                "STUDENT TODAY SESSIONS:",
                String(studentId),
                safeSessions.map(s => ({
                    sessionId: s._id,
                    scheduleId: s.schedule,
                    className: s.className,
                    subject: s.subject,
                    assignedStudents: s.assignedStudents
                }))
            );

            return res.json({
                sessions: safeSessions
            });

        } catch (error) {
            console.error(
                "STUDENT TODAY SESSIONS ERROR:",
                error
            );

            return res.status(500).json({
                message: "Unable to load today's sessions."
            });
        }
    }
);



/* ================= STUDENT COMPENSATION SESSIONS ================= */

router.get(
    "/compensation-sessions",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const sessions = await TeacherSession.find({
                sessionType: "Compensation",
                assignedStudents: req.user._id
            })
            .populate("teacher", "name")
            .sort({ date: 1, startTime: 1 });

            res.json({
                success: true,
                sessions
            });

        } catch (error) {
            console.error("Student compensation sessions error:", error);

            res.status(500).json({
                success: false,
                message: "Unable to load compensation sessions"
            });
        }
    }
);
/* ================= JOIN CLASS ================= */


router.post(
    "/join-class",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const { sessionId } = req.body;

            if (!mongoose.Types.ObjectId.isValid(sessionId)) {
                return res.status(400).json({
                    allowed: false,
                    message: "Valid session ID is required."
                });
            }

            const session = await TeacherSession.findById(sessionId);

            if (!session) {
                return res.status(404).json({
                    allowed: false,
                    message: "Session not found."
                });
            }

            // Verify assignment for BOTH regular and compensation sessions.
            const isAssigned = (session.assignedStudents || []).some(
                id => String(id) === String(req.user._id)
            );

            if (!isAssigned) {
                return res.status(403).json({
                    allowed: false,
                    message: "You are not assigned to this class."
                });
            }

            const now = new Date();

            const useIndiaCalendarDate =
    session.sessionType === "Regular";

const start = academyDateTimeToUtc(
    session.date,
    session.startTime,
    useIndiaCalendarDate
);

let end = academyDateTimeToUtc(
    session.date,
    session.endTime,
    useIndiaCalendarDate
);

            if (end <= start) {
                end = new Date(end.getTime() + 86400000);
            }

            // Allow joining 10 minutes before the scheduled start.
            const joinOpensAt = new Date(
                start.getTime() - 10 * 60000
            );

            if (now < joinOpensAt) {
                return res.status(403).json({
                    allowed: false,
                    message: "Class has not started yet."
                });
            }

            if (now > end) {
                return res.status(403).json({
                    allowed: false,
                    message: "Class has ended."
                });
            }

            // Missing expiry or expired expiry must both be rejected.
            if (
                !session.meetingExpiresAt ||
                now >= new Date(session.meetingExpiresAt)
            ) {
                return res.status(403).json({
                    allowed: false,
                    expired: true,
                    message: "This Google Meet link has expired."
                });
            }

            if (!session.meetingLink) {
                return res.status(404).json({
                    allowed: false,
                    message: "Meeting link is unavailable."
                });
            }

            // Record student joining.
            let existingStudent = session.joinedStudents.find(
                entry =>
                    String(entry.student) === String(req.user._id)
            );

            if (!existingStudent) {
                session.joinedStudents.push({
                    student: req.user._id,
                    joinedAt: now,
                    isOnline: true
                });
            } else {
                existingStudent.isOnline = true;
                existingStudent.joinedAt = now;
            }

            await session.save();

            const {
                start: startOfDay,
                end: endOfDay
            } = getAcademyDayBounds(session.date);

            await Attendance.findOneAndUpdate(
                {
                    studentId: req.user._id,
                    className: session.className,
                    subject: session.subject,
                    date: {
                        $gte: startOfDay,
                        $lte: endOfDay
                    }
                },
                {
                    studentId: req.user._id,
                    className: session.className,
                    subject: session.subject,
                    date: now,
                    status: "Present"
                },
                {
                    upsert: true,
                    new: true
                }
            );

            return res.json({
                allowed: true,
                sessionId: session._id,
                meetingLink: session.meetingLink
            });

        } catch (error) {
            console.error("STUDENT JOIN CLASS ERROR:", error);

            return res.status(500).json({
                allowed: false,
                message: "Unable to join class."
            });
        }
    }
);


/* ================= TIMETABLE ================= */

router.get("/timetable", protect, authorize("student"), async (req,res)=>{
    try{
        const schedules = await TeacherStudentSchedule.find()
        .populate("teacher","name subject")
        .sort({ day:1, startTime:1 });

        res.json({ schedules });

    }catch(err){
        res.status(500).json({message:"Server error"});
    }
});

/* ================= MY TIMETABLE ================= */


router.get("/my-timetable", protect, authorize("student"), async (req, res) => {
    try {
        const studentId = req.user.id;

        const data = await TeacherStudentSchedule.find({
            "assignments.student": studentId
        })
        .populate("teacher", "name teacherId")
        .populate("assistantTeacher", "name teacherId")
        .lean();

        const myTimetable = data.map(schedule => {
            const myAssignment = (schedule.assignments || []).find(
                assignment =>
                    String(assignment.student) === String(studentId)
            );

            return {
                ...schedule,
                subject: myAssignment?.subjects || [],
                language: myAssignment?.languages || [],
                eca: myAssignment?.eca || []
            };
        });

        res.json(myTimetable);
    } catch (error) {
        console.error("My timetable error:", error);
        res.status(500).json({ message: "Error fetching timetable" });
    }
});


/* ================= MY ATTENDANCE ================= */
const { getAttendance } = require("../controllers/attendanceController");
router.get("/my-attendance", async (req,res)=>{
    const data = await getAttendance(req.user.id);
    res.json({ data });
});

/* ================= HOMEWORK ================= */
const { getStudentHomework } = require("../controllers/homeworkController");
router.get("/homework", protect, authorize("student"), async (req,res)=>{
    const data = await getStudentHomework(req.user.id);
    res.json({ homework: data });
});
/* ================= VIEW ASSESSMENTS ================= */

const { getStudentAssessments, uploadAnswer } = require("../controllers/assessmentController");


/* ================= UPLOAD ANSWER ================= */



router.post(
"/upload-answer",
protect,
authorize("student"),
upload.single("answer"),
async(req,res)=>{
    const result = await uploadAnswer(
        req.user.id,
        req.body.assessmentId,
        req.file
    );

    res.json(result);
});

/* ================= EXAM ACTIVITY ================= */

router.post("/exam-activity", protect, authorize("student"), async(req,res)=>{
    try{
        const {assessmentId,tabSwitch} = req.body;

        const activity = new ExamActivity({
            student:req.user.id,
            assessment:assessmentId,
            tabSwitch
        });

        await activity.save();

        res.json({message:"Activity recorded"});

    }catch(error){
        res.status(500).json({message:"Error saving activity"});
    }
});

/* ================= CAMERA UPLOAD ================= */

router.post("/upload-camera", protect, authorize("student"), async(req,res)=>{
    try{
        const {assessmentId,image} = req.body;

        const camera = new ExamCamera({
            student:req.user.id,
            assessment:assessmentId,
            image
        });

        await camera.save();

        res.json({ message:"Camera frame saved" });

    }catch(error){
        res.status(500).json({ message:"Camera upload failed" });
    }
});


/* ================= STUDENT DASHBOARD ================= */

router.get("/dashboard", protect, authorize("student"), async (req,res)=>{
try{

const studentId = req.user.id;

/* STUDENT */
const student = await User.findById(studentId);

/* CLASSES */
const classes = await PeriodAssignment.find({
    "assignments.student": studentId
});
/* HOMEWORK */
const homework = await Homework.find({
    assignedTo: studentId
});

/* ASSESSMENTS */
const assessments = await Assessment.find();

/* UNIQUE SUBJECTS */
let subjectsSet = new Set();

classes.forEach(c=>{
    if(c.subject) subjectsSet.add(c.subject);
});

res.json({
    name: student.name,
    totalClasses: classes.length,
    totalSubjects: subjectsSet.size,
    homeworkCount: homework.length,
    assessmentCount: assessments.length,
    classes
});

}catch(err){
console.log(err);
res.status(500).json({message:"Dashboard error"});
}
});


/* =====================================================
   STUDENT JOINS CLASS — NOTIFY ASSIGNED TEACHER
===================================================== */

router.post(
    "/notify-teacher-join",
    protect,
    authorize("student"),
    async (req, res) => {
        let notificationRecord = null;

        try {
            const { periodId, subject } = req.body;
            const studentId = req.user.id;

            if (
                !periodId ||
                !mongoose.Types.ObjectId.isValid(periodId)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Valid period ID is required."
                });
            }

            // Find the exact scheduled period and its primary teacher.
            const schedule = await TeacherStudentSchedule.findById(periodId)
                .populate("teacher", "name whatsapp mobile role")
                .lean();

            if (!schedule) {
                return res.status(404).json({
                    success: false,
                    message: "Scheduled period not found."
                });
            }

            // Verify this student is assigned to this exact period.
            const myAssignment = (schedule.assignments || []).find(
                assignment =>
                    String(assignment.student) === String(studentId)
            );

            if (!myAssignment) {
                return res.status(403).json({
                    success: false,
                    message: "You are not assigned to this class."
                });
            }

            const teacher = schedule.teacher;

            if (!teacher || teacher.role !== "teacher") {
                return res.status(404).json({
                    success: false,
                    message: "Assigned teacher not found."
                });
            }

            // Use only a subject assigned to this student's period.
            const assignedSubjects = myAssignment.subjects || [];

            const selectedSubject = assignedSubjects.find(
                value =>
                    String(value).trim().toLowerCase() ===
                    String(subject || "").trim().toLowerCase()
            );

            const finalSubject =
                selectedSubject ||
                assignedSubjects[0] ||
                "General";

            // Get the student's name from the authenticated account.
            const student = await User.findById(studentId)
                .select("name");

            if (!student) {
                return res.status(404).json({
                    success: false,
                    message: "Student account not found."
                });
            }

            // Teacher WhatsApp number.
            const rawPhone = teacher.whatsapp || teacher.mobile || "";
            let phone = String(rawPhone).replace(/\D/g, "");

            // Add India country code for stored 10-digit numbers.
            if (phone.length === 10) {
                phone = "91" + phone;
            }

            if (phone.length < 10 || phone.length > 15) {
                return res.status(400).json({
                    success: false,
                    message: "Teacher WhatsApp number is missing or invalid."
                });
            }

            // Use the Indian calendar date for daily duplicate protection.
            const dateParts = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(new Date());

            const dateValues = {};
            dateParts.forEach(part => {
                dateValues[part.type] = part.value;
            });

            const dateKey =
                dateValues.year + "-" +
                dateValues.month + "-" +
                dateValues.day;

            // Atomically reserve one notification for this student/period/day.
            try {
                notificationRecord = await StudentJoinNotification.create({
                    periodId: schedule._id,
                    studentId,
                    dateKey,
                    status: "processing"
                });
            } catch (duplicateError) {
                if (duplicateError.code === 11000) {
                    return res.json({
                        success: true,
                        alreadyNotified: true,
                        message: "Teacher was already notified for this student today."
                    });
                }

                throw duplicateError;
            }

            // Send approved Meta Utility template.
            const result = await sendWhatsAppTemplate(
                phone,
                [
                    student.name || "Student",
                    schedule.className || "Class",
                    finalSubject
                ],
                "gpa_student_joined_class"
            );

            if (result && result.success === false) {
                await StudentJoinNotification.findByIdAndDelete(
                    notificationRecord._id
                );

                return res.status(502).json({
                    success: false,
                    message: "WhatsApp notification was not accepted by the sending service."
                });
            }

            await StudentJoinNotification.findByIdAndUpdate(
                notificationRecord._id,
                { status: "sent" }
            );

            return res.json({
                success: true,
                message: "Teacher notified successfully.",
                teacherName: teacher.name,
                studentName: student.name,
                className: schedule.className,
                subject: finalSubject
            });

        } catch (error) {
            console.error(
                "STUDENT JOIN TEACHER WHATSAPP ERROR:",
                error
            );

            // Allow retry if the send operation failed.
            if (notificationRecord) {
                await StudentJoinNotification.findByIdAndDelete(
                    notificationRecord._id
                ).catch(() => {});
            }

            return res.status(500).json({
                success: false,
                message: "Unable to notify the teacher."
            });
        }
    }
);


/* ================= GET MEETING LINK ================= */


/* ================= GET MEETING LINK FROM TEACHER STUDENT SCHEDULE ================= */

router.get(
    "/meeting-link/:periodId",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const schedule = await TeacherStudentSchedule
                .findById(req.params.periodId)
                .populate("teacher", "name meetingLink role")
                .populate("assistantTeacher", "name meetingLink role")
                .lean();

            if (!schedule) {
                return res.status(404).json({
                    message: "Teacher student schedule not found"
                });
            }

            // Verify that this student belongs to this schedule
            const myAssignment = (schedule.assignments || []).find(
                assignment =>
                    String(assignment.student) === String(req.user.id)
            );

            if (!myAssignment) {
                return res.status(403).json({
                    message: "You are not assigned to this class"
                });
            }

            // Get the teacher's meeting link
            const teacher = schedule.teacher;

            if (!teacher || !teacher.meetingLink) {
                return res.status(404).json({
                    message: "Teacher meeting link not found"
                });
            }

            console.log("TeacherStudentSchedule ID:", schedule._id);
            console.log("Student ID:", req.user.id);

            return res.json({
                scheduleId: schedule._id,
                teacherId: teacher._id,
                teacherName: teacher.name,
                className: schedule.className,
                day: schedule.day,
                startTime: schedule.startTime,
                endTime: schedule.endTime,
                subjects: myAssignment.subjects || [],
                meetingLink: teacher.meetingLink
            });

        } catch (err) {
            console.error("Meeting link error:", err);

            return res.status(500).json({
                message: "Server error fetching meeting link"
            });
        }
    }
);



router.get(
"/verify-class/:periodId",
protect,
authorize("student"),
async(req,res)=>{

try{

const period =
await PeriodAssignment
.findById(req.params.periodId);

if(!period){

return res.status(404).json({
allowed:false
});

}

const assigned =
period.assignments.some(a=>

a.student.toString()===req.user.id

);

if(!assigned){

return res.status(403).json({
allowed:false
});

}

res.json({

allowed:true,

period

});

}catch(err){

res.status(500).json({
allowed:false
});

}

});

/* =========================================================
   STUDENT - ACADEMIC CONTINUITY NOTICE
   ========================================================= */

router.get(
    "/academic-continuity/:studentId",
    async (req, res) => {

        try {

            const studentId =
                req.params.studentId;


            if (!studentId) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Student ID is required."

                });

            }


            /*
            =================================================
            FIND APPROVED TEACHER LEAVES
            =================================================
            */

            const approvedLeaves =
                await TeacherLeave.find({

                    status: "Approved"

                })
                .sort({
                    date: 1,
                    createdAt: -1
                });


            /*
            =================================================
            FIND THE PERIODS WHERE THIS STUDENT IS ASSIGNED
            =================================================
            */

            const studentPeriods =
                await PeriodAssignment.find({

                    "assignments.student":
                        studentId

                });


            if (
                !studentPeriods.length ||
                !approvedLeaves.length
            ) {

                return res.json({

                    success: true,

                    data: []

                });

            }


            /*
            =================================================
            MATCH APPROVED LEAVE WITH STUDENT'S PERIOD
            =================================================
            */

            const notices = [];


            for (
                const leave
                of approvedLeaves
            ) {


                /*
                ------------------------------------------------
                Prefer the exact periodAssignment reference
                ------------------------------------------------
                */

                let matchedPeriod =
                    null;


                if (
                    leave.periodAssignment
                ) {

                    matchedPeriod =
                        studentPeriods.find(
                            period =>
                                String(
                                    period._id
                                ) ===
                                String(
                                    leave.periodAssignment
                                )
                        );

                }


                /*
                ------------------------------------------------
                Fallback matching
                ------------------------------------------------
                */

                if (!matchedPeriod) {

                    matchedPeriod =
                        studentPeriods.find(
                            period =>

                                String(
                                    period.teacher
                                ) ===
                                String(
                                    leave.teacher
                                )

                                &&

                                String(
                                    period.className
                                ).trim()
                                ===
                                String(
                                    leave.className
                                ).trim()

                                &&

                                String(
                                    period.subject || ""
                                ).trim()
                                ===
                                String(
                                    leave.subject || ""
                                ).trim()

                                &&

                                String(
                                    period.day
                                ).trim()
                                ===
                                String(
                                    leave.day
                                ).trim()

                                &&

                                String(
                                    period.startTime
                                ).trim()
                                ===
                                String(
                                    leave.startTime
                                ).trim()

                        );

                }


                if (!matchedPeriod) {

                    continue;

                }


                /*
                =================================================
                BUILD STUDENT NOTICE
                =================================================
                */

                notices.push({

                    leaveId:
                        leave._id,

                    leaveDate:
                        leave.date,

                    leaveDay:
                        leave.day,

                    className:
                        leave.className,

                    subject:
                        leave.subject,

                    startTime:
                        leave.startTime,

                    endTime:
                        leave.endTime,

                    teacherName:
                        leave.teacherName,

                    leaveCategory:
                        leave.leaveCategory,

                    leaveSubcategory:
                        leave.leaveSubcategory,

                    explanation:
                        leave.explanation || "",

                    compensationDate:
                        leave.compensationDate
                        || null,

                    compensationStartTime:
                        leave.compensationStartTime
                        || null,

                    compensationEndTime:
                        leave.compensationEndTime
                        || null

                });

            }


            res.json({

                success: true,

                data: notices

            });


        } catch (error) {

            console.error(
                "ACADEMIC CONTINUITY ERROR:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Unable to load academic continuity notices."

            });

        }

    }
);/* =========================================================
   STUDENT - ACADEMIC CONTINUITY NOTICE
   ========================================================= */

router.get(
    "/academic-continuity/:studentId",
    async (req, res) => {

        try {

            const studentId =
                req.params.studentId;


            if (!studentId) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Student ID is required."

                });

            }


            /*
            =================================================
            FIND APPROVED TEACHER LEAVES
            =================================================
            */

            const approvedLeaves =
                await TeacherLeave.find({

                    status: "Approved"

                })
                .sort({
                    date: 1,
                    createdAt: -1
                });


            /*
            =================================================
            FIND THE PERIODS WHERE THIS STUDENT IS ASSIGNED
            =================================================
            */

            const studentPeriods =
                await PeriodAssignment.find({

                    "assignments.student":
                        studentId

                });


            if (
                !studentPeriods.length ||
                !approvedLeaves.length
            ) {

                return res.json({

                    success: true,

                    data: []

                });

            }


            /*
            =================================================
            MATCH APPROVED LEAVE WITH STUDENT'S PERIOD
            =================================================
            */

            const notices = [];


            for (
                const leave
                of approvedLeaves
            ) {


                /*
                ------------------------------------------------
                Prefer the exact periodAssignment reference
                ------------------------------------------------
                */

                let matchedPeriod =
                    null;


                if (
                    leave.periodAssignment
                ) {

                    matchedPeriod =
                        studentPeriods.find(
                            period =>
                                String(
                                    period._id
                                ) ===
                                String(
                                    leave.periodAssignment
                                )
                        );

                }


                /*
                ------------------------------------------------
                Fallback matching
                ------------------------------------------------
                */

                if (!matchedPeriod) {

                    matchedPeriod =
                        studentPeriods.find(
                            period =>

                                String(
                                    period.teacher
                                ) ===
                                String(
                                    leave.teacher
                                )

                                &&

                                String(
                                    period.className
                                ).trim()
                                ===
                                String(
                                    leave.className
                                ).trim()

                                &&

                                String(
                                    period.subject || ""
                                ).trim()
                                ===
                                String(
                                    leave.subject || ""
                                ).trim()

                                &&

                                String(
                                    period.day
                                ).trim()
                                ===
                                String(
                                    leave.day
                                ).trim()

                                &&

                                String(
                                    period.startTime
                                ).trim()
                                ===
                                String(
                                    leave.startTime
                                ).trim()

                        );

                }


                if (!matchedPeriod) {

                    continue;

                }


                /*
                =================================================
                BUILD STUDENT NOTICE
                =================================================
                */

                notices.push({

                    leaveId:
                        leave._id,

                    leaveDate:
                        leave.date,

                    leaveDay:
                        leave.day,

                    className:
                        leave.className,

                    subject:
                        leave.subject,

                    startTime:
                        leave.startTime,

                    endTime:
                        leave.endTime,

                    teacherName:
                        leave.teacherName,

                    leaveCategory:
                        leave.leaveCategory,

                    leaveSubcategory:
                        leave.leaveSubcategory,

                    explanation:
                        leave.explanation || "",

                    compensationDate:
                        leave.compensationDate
                        || null,

                    compensationStartTime:
                        leave.compensationStartTime
                        || null,

                    compensationEndTime:
                        leave.compensationEndTime
                        || null

                });

            }


            res.json({

                success: true,

                data: notices

            });


        } catch (error) {

            console.error(
                "ACADEMIC CONTINUITY ERROR:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Unable to load academic continuity notices."

            });

        }

    }
);
module.exports = router;