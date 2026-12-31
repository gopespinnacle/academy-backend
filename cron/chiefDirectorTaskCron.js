const cron = require("node-cron");
const { generateChiefDirectorDailyTasks } = require("../services/chiefDirectorTaskGenerator");
const ChiefDirectorTask = require("../models/ChiefDirectorTask");

let started = false;

async function markOverdueTasks() {
    const now = new Date();
    const result = await ChiefDirectorTask.updateMany(
        {
            deadlineAt: { $lt: now },
            status: { $in: ["Not Started", "In Progress", "Pending", "Returned for Correction"] }
        },
        {
            $set: { status: "Overdue" },
            $push: {
                history: {
                    action: "Automatically marked overdue",
                    note: "The approved deadline passed without an accepted completion.",
                    // System actor is represented by the task creator to keep the required user reference valid.
                    by: null,
                    role: "system",
                    at: now
                }
            }
        }
    );
    return result.modifiedCount || 0;
}

function startChiefDirectorTaskCron() {
    if (started) return;
    started = true;

    // 10:30 AM Asia/Kolkata, Monday through Sunday.
    cron.schedule(
    "0 4 * * *", async () => {
        try {
            const result = await generateChiefDirectorDailyTasks();
            console.log("CHIEF DIRECTOR DAILY TASK GENERATION:", result);
        } catch (err) {
            console.error("CHIEF DIRECTOR TASK GENERATION ERROR:", err);
        }
    }, { timezone: "Asia/Kolkata" });

    // Check each minute so tasks become overdue promptly after the deadline.
    cron.schedule("* * * * *", async () => {
        try {
            const now = new Date();
            const local = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
            }).format(now);
            if (local === "17:00") {
                const count = await markOverdueTasks();
                if (count) console.log(`CHIEF DIRECTOR TASKS MARKED OVERDUE: ${count}`);
            }
        } catch (err) {
            console.error("CHIEF DIRECTOR OVERDUE CHECK ERROR:", err);
        }
    }, { timezone: "Asia/Kolkata" });

    // Generate today's tasks on startup only if 4:00 AM has passed.
// Recover tasks if Render was unavailable at 4:00 AM.

const currentIndiaTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
}).format(new Date());

if (currentIndiaTime >= "04:00") {
    generateChiefDirectorDailyTasks().catch(error => {
        console.error(
            "STARTUP TASK GENERATION ERROR:",
            error
        );
    });
}
}

module.exports = { startChiefDirectorTaskCron };
