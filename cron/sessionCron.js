
const cron = require("node-cron");

const TeacherStudentSchedule =
    require("../models/TeacherStudentSchedule");

const TeacherSession =
    require("../models/TeacherSession");

const User = require("../models/User");

const {
    createGoogleMeet
} = require("../services/googleMeetService");

// ==========================================
// INDIA DATE HELPERS
// ==========================================

function getIndiaDateDetails() {
    const now = new Date();

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "long"
    }).formatToParts(now);

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    const dateKey =
        `${values.year}-${values.month}-${values.day}`;

    const start = new Date(
        `${dateKey}T00:00:00+05:30`
    );

    const end = new Date(
        start.getTime() + 86400000 - 1
    );

    return {
        dateKey,
        todayName: values.weekday,
        start,
        end
    };
}

// ==========================================
// DAILY GOOGLE MEET SESSION GENERATOR
// Runs at midnight India time
// ==========================================

cron.schedule(
    "0 0 * * *",
    async () => {
        console.log(
            "Running GPA Google Meet daily session generator..."
        );

        try {
            const {
                dateKey,
                todayName,
                start,
                end
            } = getIndiaDateDetails();

            console.log("India date:", dateKey);
            console.log("Day:", todayName);

            const schedules =
                await TeacherStudentSchedule.find({
                    day: todayName
                }).populate("teacher", "name");

            console.log(
                "Schedules found:",
                schedules.length
            );

            let created = 0;
            let skipped = 0;
            let failed = 0;

            for (const schedule of schedules) {
                try {

                    // Check whether today's session already exists
                    const exists =
                        await TeacherSession.findOne({
                            teacher: schedule.teacher._id,
                            schedule: schedule._id,
                            date: {
                                $gte: start,
                                $lte: end
                            },
                            sessionType: "Regular"
                        });

                    if (exists) {
                        console.log(
                            "Session already exists:",
                            schedule._id
                        );

                        skipped++;
                        continue;
                    }

                    // Create a separate Google Meet for this class
                    const meet =
                        await createGoogleMeet();

                    const assignedStudents =
                        (schedule.assignments || [])
                            .map(item => item.student)
                            .filter(Boolean);

                    const subject =
                        Array.isArray(schedule.subject)
                            ? schedule.subject.join(", ")
                            : String(schedule.subject || "");

                    // Create today's session
                    await TeacherSession.create({

                        teacher: schedule.teacher._id,

                        teacherName:
                            schedule.teacher.name || "",

                        schedule: schedule._id,

                        className: schedule.className,

                        subject,

                        day: schedule.day,

                        date: start,

                        startTime: schedule.startTime,

                        endTime: schedule.endTime,

                        meetingLink: meet.meetingUri,

                        assignedStudents,

                        sessionType: "Regular",

                        status: "Pending",

                        joinBufferMinutes: 10

                    });

                    console.log(
                        "Google Meet session created:",
                        schedule.className,
                        meet.meetingUri
                    );

                    created++;

                } catch (scheduleError) {

                    failed++;

                    console.error(
                        "Failed to create session for schedule:",
                        String(schedule._id),
                        scheduleError.response?.data ||
                        scheduleError.message
                    );

                }
            }

            console.log(
                "GPA DAILY SESSION GENERATION COMPLETE",
                {
                    date: dateKey,
                    created,
                    skipped,
                    failed
                }
            );

        } catch (error) {

            console.error(
                "GPA SESSION CRON ERROR:",
                error.response?.data || error.message
            );

        }
    },
    {
        timezone: "Asia/Kolkata"
    }
);

console.log(
    "GPA Google Meet session cron registered."
);
