
const TeacherStudentSchedule =
    require("../models/TeacherStudentSchedule");

const TeacherSession =
    require("../models/TeacherSession");

const { createGoogleMeet } =
    require("./googleMeetService");

const TIME_ZONE = "Asia/Kolkata";
const API_INTERVAL_MS = 15000;

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

const runningSchedules = new Map();
let lastApiRequestAt = 0;

// Get today's date and weekday in Indian time.
function getIndiaDateInfo() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "long"
    }).formatToParts(new Date());

    const get = type =>
        parts.find(p => p.type === type)?.value;

    const dateKey =
        `${get("year")}-${get("month")}-${get("day")}`;

    const start =
        new Date(`${dateKey}T00:00:00+05:30`);

    return {
        dateKey,
        day: get("weekday"),
        start,
        end: new Date(start.getTime() + 86400000 - 1)
    };
}

function getScheduledEndDate(dateStart, endTime, startTime) {
    const parseTime = value => {
        const match = /^(\d{2}):(\d{2})$/.exec(
            String(value || "")
        );

        if (!match) {
            throw new Error(`Invalid schedule time: ${value}`);
        }

        const hour = Number(match[1]);
        const minute = Number(match[2]);

        if (hour > 23 || minute > 59) {
            throw new Error(`Invalid schedule time: ${value}`);
        }

        return hour * 60 + minute;
    };

    const startMinutes = parseTime(startTime);
    let endMinutes = parseTime(endTime);

    // Support periods crossing midnight.
    if (endMinutes <= startMinutes) {
        endMinutes += 1440;
    }

    return new Date(
        dateStart.getTime() + endMinutes * 60000
    );
}

async function waitForApiInterval() {
    const elapsed = Date.now() - lastApiRequestAt;

    if (lastApiRequestAt && elapsed < API_INTERVAL_MS) {
        await sleep(API_INTERVAL_MS - elapsed);
    }
}

async function createMeetWithRetry() {
    const waits = [30000, 60000, 120000];

    for (let attempt = 0; attempt <= waits.length; attempt++) {
        await waitForApiInterval();

        try {
            const result = await createGoogleMeet();
            lastApiRequestAt = Date.now();

            return result;
        } catch (error) {
            lastApiRequestAt = Date.now();

            const quotaError =
                error.response?.status === 429 ||
                error.code === 429 ||
                error.response?.data?.error?.status ===
                    "RESOURCE_EXHAUSTED";

            if (!quotaError || attempt === waits.length) {
                throw error;
            }

            console.log(
                `Google Meet quota limit. Retrying in ${waits[attempt] / 1000} seconds.`
            );

            await sleep(waits[attempt]);
        }
    }
}

// Generate one meeting link for one scheduled period today.
async function generateOneSchedule(scheduleId, today) {
    const schedule = await TeacherStudentSchedule.findById(
        scheduleId
    ).populate("teacher", "name");

    if (!schedule) {
        throw new Error("Teacher schedule not found.");
    }

    if (!schedule.teacher) {
        throw new Error("Schedule teacher not found.");
    }

    // Only generate links for today's scheduled weekday.
    if (schedule.day !== today.day) {
        return {
            status: "skipped",
            reason: "Not scheduled for today."
        };
    }

    const assignedStudents =
        (schedule.assignments || [])
            .map(item => item.student?._id || item.student)
            .filter(Boolean);

    // Check whether today's session already exists.
    let session = await TeacherSession.findOne({
        schedule: schedule._id,
        date: {
            $gte: today.start,
            $lte: today.end
        },
        sessionType: "Regular"
    });

    // Never generate another link if today's link already exists.
    if (session?.meetingLink) {
        return {
            status: "skipped",
            reason: "Today's meeting link already exists.",
            sessionId: session._id,
            date: today.dateKey
        };
    }

    const meetingEndAt = getScheduledEndDate(
        today.start,
        schedule.endTime,
        schedule.startTime
    );

    const meetingCreatedAt = new Date();

    const meetingExpiresAt = new Date(
        meetingEndAt.getTime() + 24 * 60 * 60 * 1000
    );

    // Create a fresh Google Meet space.
    const meet = await createMeetWithRetry();

    if (!meet?.meetingUri) {
        throw new Error("Google did not return a meeting URL.");
    }

    const subject = Array.isArray(schedule.subject)
        ? schedule.subject.join(", ")
        : schedule.subject || "";

    const sessionData = {
        teacher: schedule.teacher._id,
        teacherName: schedule.teacher.name,
        schedule: schedule._id,
        className: schedule.className,
        subject,
        day: schedule.day,
        date: today.start,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        meetingLink: meet.meetingUri,
        spaceName: meet.spaceName || "",
        meetingCreatedAt,
        meetingExpiresAt,
        assignedStudents,
        sessionType: "Regular",
        status: "Pending",
        joinBufferMinutes: 10
    };

    if (session) {
        Object.assign(session, sessionData);
        await session.save();

        return {
            status: "repaired",
            sessionId: session._id,
            date: today.dateKey
        };
    }

    session = await TeacherSession.create(sessionData);

    return {
        status: "created",
        sessionId: session._id,
        date: today.dateKey
    };
}

async function generateForSchedule(scheduleId, today) {
    // Separate duplicate protection for each date and schedule.
    const key = `${today.dateKey}:${String(scheduleId)}`;

    // If generation is already running, reuse the same task.
    if (runningSchedules.has(key)) {
        console.log(
            `GPA: Duplicate generation prevented for ${key}`
        );

        return runningSchedules.get(key);
    }

    const task = (async () => {
        try {
            return await generateOneSchedule(scheduleId, today);
        } finally {
            runningSchedules.delete(key);
        }
    })();

    runningSchedules.set(key, task);

    return task;
}

// Main daily generator.
async function generateDailyMeetSessions() {
    const today = getIndiaDateInfo();

    const result = {
        date: today.dateKey,
        weekday: today.day,
        created: 0,
        repaired: 0,
        skipped: 0,
        failed: 0,
        details: []
    };

    const schedules = await TeacherStudentSchedule.find({
        day: today.day
    }).select("_id");

    console.log(
        `GPA: Generating meetings for ${today.day}, ${today.dateKey}. Periods found: ${schedules.length}`
    );

    for (const schedule of schedules) {
        try {
            const outcome = await generateForSchedule(
                schedule._id,
                today
            );

            if (outcome.status === "created") {
                result.created++;
            } else if (outcome.status === "repaired") {
                result.repaired++;
            } else {
                result.skipped++;
            }

            result.details.push({
                scheduleId: String(schedule._id),
                ...outcome
            });

        } catch (error) {
            result.failed++;

            console.error(
                "GPA MEET GENERATION ERROR:",
                schedule._id,
                error.response?.data || error.message
            );

            result.details.push({
                scheduleId: String(schedule._id),
                status: "failed",
                error: error.message
            });
        }
    }

    console.log("GPA DAILY MEET GENERATION:", result);

    return {
        success: result.failed === 0,
        ...result
    };
}

async function generateMeetForSchedule(scheduleId) {
    const today = getIndiaDateInfo();

    return generateForSchedule(scheduleId, today);
}

module.exports = {
    generateDailyMeetSessions,
    generateMeetForSchedule
};
