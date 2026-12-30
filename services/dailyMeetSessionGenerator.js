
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

// Prevent duplicate generation for the same schedule in this process.
const runningSchedules = new Map();
let lastApiRequestAt = 0;

function getIndiaDateInfo(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "long"
    }).formatToParts(date);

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

function getIndiaMinutesNow() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date());

    const hour = Number(
        parts.find(p => p.type === "hour")?.value
    );

    const minute = Number(
        parts.find(p => p.type === "minute")?.value
    );

    return hour * 60 + minute;
}

function getNextOccurrence(day, startTime) {
    const weekdays = [
        "Sunday", "Monday", "Tuesday",
        "Wednesday", "Thursday", "Friday", "Saturday"
    ];

    const today = getIndiaDateInfo();

    const currentIndex = weekdays.indexOf(today.day);
    const targetIndex = weekdays.indexOf(day);

    if (targetIndex === -1) return null;

    const match = /^(\d{2}):(\d{2})$/.exec(
        String(startTime || "")
    );

    if (!match) return null;

    const hour = Number(match[1]);
    const minute = Number(match[2]);

    if (hour > 23 || minute > 59) return null;

    let difference =
        (targetIndex - currentIndex + 7) % 7;

    // If today's class has already started, schedule next week's occurrence.
    if (
        difference === 0 &&
        getIndiaMinutesNow() >= hour * 60 + minute
    ) {
        difference = 7;
    }

    const occurrenceDate = new Date(
        today.start.getTime() + difference * 86400000
    );

    return getIndiaDateInfo(occurrenceDate);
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

async function generateOneSchedule(scheduleId) {
    const schedule = await TeacherStudentSchedule.findById(
        scheduleId
    ).populate("teacher", "name");

    if (!schedule) {
        throw new Error("Teacher schedule not found.");
    }

    if (!schedule.teacher) {
        throw new Error("Schedule teacher not found.");
    }

    const assignedStudents =
        (schedule.assignments || [])
            .map(item => item.student?._id || item.student)
            .filter(Boolean);

    if (!assignedStudents.length) {
        return { status: "skipped", reason: "No assigned students." };
    }

    const occurrence = getNextOccurrence(
        schedule.day,
        schedule.startTime
    );

    if (!occurrence) {
        throw new Error(
            `Invalid schedule day or start time: ${schedule.day}, ${schedule.startTime}`
        );
    }

    let session = await TeacherSession.findOne({
        teacher: schedule.teacher._id,
        schedule: schedule._id,
        date: {
            $gte: occurrence.start,
            $lte: occurrence.end
        },
        sessionType: "Regular"
    });

    if (session?.meetingLink) {
        return {
            status: "skipped",
            reason: "Meeting link already exists.",
            sessionId: session._id,
            date: occurrence.dateKey
        };
    }

    const meet = await createMeetWithRetry();

    const meetingCreatedAt = new Date();

// Expiry: 24 hours after the scheduled class ends.
const [endHour, endMinute] = String(schedule.endTime)
    .split(":")
    .map(Number);

if (
    !Number.isInteger(endHour) ||
    !Number.isInteger(endMinute) ||
    endHour < 0 || endHour > 23 ||
    endMinute < 0 || endMinute > 59
) {
    throw new Error("Invalid schedule end time.");
}

const meetingEndAt = new Date(
    occurrence.start.getTime() +
    (endHour * 60 + endMinute) * 60000
);

const meetingExpiresAt = new Date(
    meetingEndAt.getTime() + 24 * 60 * 60 * 1000
);

    if (!meet?.meetingUri) {
        throw new Error("Google did not return a meeting URL.");
    }
    

   if (session) {
    session.meetingLink = meet.meetingUri;

    if (TeacherSession.schema.path("spaceName")) {
        session.spaceName = meet.spaceName || "";
    }

    session.meetingCreatedAt = meetingCreatedAt;
    session.meetingExpiresAt = meetingExpiresAt;

    await session.save();

        return {
            status: "repaired",
            sessionId: session._id,
            date: occurrence.dateKey
        };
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
    date: occurrence.start,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    meetingLink: meet.meetingUri,
    meetingCreatedAt,
    meetingExpiresAt,
    assignedStudents,
    sessionType: "Regular",
    status: "Pending",
    joinBufferMinutes: 10
};

    if (TeacherSession.schema.path("spaceName")) {
        sessionData.spaceName = meet.spaceName || "";
    }

    session = await TeacherSession.create(sessionData);

    return {
        status: "created",
        sessionId: session._id,
        date: occurrence.dateKey
    };
}

async function generateForSchedule(scheduleId) {
    const key = String(scheduleId);

    // Concurrent requests for the same schedule share one generation task.
    if (runningSchedules.has(key)) {
        return runningSchedules.get(key);
    }

    const task = (async () => {
        try {
            return await generateOneSchedule(scheduleId);
        } finally {
            runningSchedules.delete(key);
        }
    })();

    runningSchedules.set(key, task);

    return task;
}

async function generateDailyMeetSessions() {
    const result = {
        created: 0,
        repaired: 0,
        skipped: 0,
        failed: 0,
        details: []
    };

    const schedules = await TeacherStudentSchedule.find()
        .select("_id");

    for (const schedule of schedules) {
        try {
            const outcome = await generateForSchedule(schedule._id);

            if (outcome.status === "created") result.created++;
            else if (outcome.status === "repaired") result.repaired++;
            else result.skipped++;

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

    return {
        success: result.failed === 0,
        ...result
    };
}

async function generateMeetForSchedule(scheduleId) {
    return generateForSchedule(scheduleId);
}

module.exports = {
    generateDailyMeetSessions,
    generateMeetForSchedule
};
