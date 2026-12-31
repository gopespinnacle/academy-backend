const User = require("../models/User");
const ChiefDirectorTask = require("../models/ChiefDirectorTask");

const TASK_TEMPLATES = [
    {
        key: "audience-research",
        title: "Discover and qualify five new parent-audience communities",
        category: "Lead Generation",
        priority: "High",
        objective: "Find five relevant online communities where parents discuss school learning, tutoring or academic support. Record the community URL, audience fit, group rules and a permitted next step. Do not collect private member details.",
        whyItMatters: "A qualified audience list gives the academy a repeatable, permission-based way to reach parents who may need online tuition.",
        instructions: [
            "Open Google Search and Facebook. Search the phrases listed below and identify communities that are genuinely relevant to parents of school-age children.",
            "Open each community and read its rules, description and recent public posts. Confirm that education or service information is allowed before planning any outreach.",
            "Select five communities with a clear parent or school-learning audience. Avoid inactive, unrelated, suspicious or spam-heavy groups.",
            "Create a short record for each: community name, public URL, platform, audience/grade fit, rules about promotion, activity observation and the next permitted action.",
            "If group-admin permission is required, send the permission request below. Do not post promotional content until permission is granted.",
            "Submit the five records and links in the task evidence. If fewer than five qualify, explain what you searched and why the others were rejected."
        ],
        sources: ["Google Search", "Facebook public group pages", "Relevant public parent/community pages"],
        searchTerms: ['"parents group" + city/region', '"CBSE parents" group', '"online tuition for school students" community', '"homeschooling parents India"'],
        communicationTemplate: "Hello Admin, I represent Gopes Pinnacle Academy, an online learning academy. I noticed your community supports parents with school-learning discussions. May I share one useful, non-spam educational resource or academy information if it is relevant and permitted by your group rules? I will follow your guidelines. Thank you.",
        target: "Five qualified community records, each with a working public URL and group-rule check.",
        deliverables: ["A list/table of five qualified communities", "A one-line audience-fit note for each", "A permitted next action for each"],
        evidenceRequired: ["Public community URLs", "Screenshots showing community name/rules where practical", "Copy of admin permission request if sent"],
        completionCriteria: ["Five relevant communities are documented, or a clear search log explains why five could not be qualified.", "No private member data is collected.", "No unsolicited bulk messages or unauthorised promotional posts are made."],
        mistakesToAvoid: ["Do not scrape or export member names, phone numbers or email addresses.", "Do not post advertisements where group rules prohibit them.", "Do not count the same community twice.", "Do not treat a large member count as proof of relevance."]
    },
    {
        key: "content-plan",
        title: "Prepare and publish one parent-focused educational content item",
        category: "Social Media",
        priority: "High",
        objective: "Create one useful, accurate post or short-video concept that answers a real parent concern and introduces the academy naturally.",
        whyItMatters: "Consistent useful content builds trust and gives parents a reason to enquire without relying only on direct promotion.",
        instructions: [
            "Choose one parent concern: difficulty understanding a school concept, lack of confidence, exam preparation, learning gaps or the value of structured support.",
            "Write one clear takeaway for the parent. Keep the language simple and suitable for the intended grade range.",
            "Prepare a short script or caption with: opening hook, useful explanation, practical tip and a gentle call to action.",
            "Check spelling, factual accuracy, grade suitability and academy branding before publishing.",
            "Publish on an academy-approved social channel, or save the finished creative and proposed caption for Founder approval if publishing access is not authorised.",
            "Submit the live URL or the final creative/script and explain which parent concern it addresses."
        ],
        sources: ["Gopes Pinnacle Academy website", "Academy's approved social accounts", "Official curriculum or textbook references for factual checks"],
        searchTerms: ["common parent concerns online tuition", "grade-specific learning difficulties", "school subject concept explanation"],
        communicationTemplate: "Is your child finding [topic] difficult? Try this simple approach: [one useful tip]. At Gopes Pinnacle Academy, we support structured learning through online classes. Message us to learn more.",
        target: "One complete parent-focused content item, ready to publish or submitted for approval.",
        deliverables: ["Final video/post creative or script", "Caption", "Intended audience and parent concern"],
        evidenceRequired: ["Published post URL, or final creative/script file", "Screenshot of published item if available"],
        completionCriteria: ["Content has one clear educational takeaway.", "Claims are accurate and not exaggerated.", "Academy branding and call to action are appropriate."],
        mistakesToAvoid: ["Do not make guaranteed-result claims.", "Do not use student photos or personal details without permission.", "Do not publish unapproved pricing or offers."]
    },
    {
        key: "market-intelligence",
        title: "Research five comparable online learning providers",
        category: "Market Research",
        priority: "Medium",
        objective: "Review five relevant providers to understand publicly visible positioning, subjects, grade ranges, class formats and parent-facing messages. Use the findings to recommend one practical improvement for GPA.",
        whyItMatters: "Structured market research helps the academy make informed decisions instead of copying competitors or guessing what parents value.",
        instructions: [
            "Search for five online tuition or learning providers serving school students in India or the relevant target market.",
            "Use only publicly available information from official websites and public social pages.",
            "For each provider, record its name, website, grades served, subjects, delivery format, visible differentiators and any publicly displayed price (write 'not published' if absent).",
            "Record one strength and one gap or unanswered parent question for each provider.",
            "Compare the five providers and identify two opportunities that fit GPA's current capacity.",
            "Submit the comparison and a short recommendation. Do not contact competitors or misrepresent yourself."
        ],
        sources: ["Provider official websites", "Public Instagram/Facebook/YouTube pages", "Publicly displayed course/fee pages"],
        searchTerms: ["online tuition India CBSE grades 1 to 12", "online tutoring academy school students", "online group tuition classes India"],
        communicationTemplate: "",
        target: "Five provider profiles and two evidence-based opportunities for GPA.",
        deliverables: ["Five-row competitor comparison", "Two practical recommendations", "Source links"],
        evidenceRequired: ["Official provider URLs", "Screenshots or notes supporting key comparisons"],
        completionCriteria: ["All five providers are relevant.", "Facts are linked to public sources.", "Recommendations are specific and realistic."],
        mistakesToAvoid: ["Do not guess unpublished prices.", "Do not copy competitor content.", "Do not treat promotional claims as independently verified outcomes."]
    },
    {
        key: "video-pipeline",
        title: "Build the next three short-video ideas for parent engagement",
        category: "Video Marketing",
        priority: "Medium",
        objective: "Prepare three short-video concepts that are useful to parents and students, with a hook, core message, visual direction and call to action.",
        whyItMatters: "A small, consistent content pipeline prevents last-minute posting and supports steady audience growth.",
        instructions: [
            "Select three different topics connected to school learning, study habits, common misconceptions or how online classes work.",
            "For each topic, write a hook that can be delivered in the first three seconds.",
            "Write a 30–45 second script with one main idea, a simple example and a closing line.",
            "Describe the visuals or demonstration needed. Use academy-approved assets only.",
            "Add a caption and a suitable call to action for parents.",
            "Submit all three scripts and identify which one should be produced first."
        ],
        sources: ["Academy curriculum and teaching topics", "Public questions from parents", "Academy's approved content library"],
        searchTerms: ["common student misconceptions [subject]", "study tips for [grade] students", "parent questions about online tuition"],
        communicationTemplate: "",
        target: "Three distinct, production-ready short-video concepts.",
        deliverables: ["Three scripts", "Three captions", "Visual notes and priority order"],
        evidenceRequired: ["Document or text containing all three concepts"],
        completionCriteria: ["Each concept has a hook, useful message, visual direction and CTA.", "Topics are distinct and age-appropriate."],
        mistakesToAvoid: ["Do not use unsupported facts.", "Do not make all three videos advertisements.", "Do not reuse the same hook or topic."]
    }
];

function indiaDateKey(date = new Date()) {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(date);
}

function indiaDeadline(dateKey) {
    // 17:00 Asia/Kolkata = 11:30 UTC
    return new Date(`${dateKey}T11:30:00.000Z`);
}

async function generateChiefDirectorDailyTasks(now = new Date()) {
    const director = await User.findOne({ role: "chief_director" }).select("_id");
    if (!director) return { created: 0, message: "No Chief Director account found." };

    const workDate = indiaDateKey(now);
    // Official task commencement date
const TASK_START_DATE = "2027-01-04";

if (workDate < TASK_START_DATE) {
    return {
        created: 0,
        message: "Daily tasks will officially start on 4 January 2027."
    };
}
    const deadlineAt = indiaDeadline(workDate);
    let created = 0;

    // Rotate a manageable set of guided tasks by day; every task remains individually reviewable.
    const dayNumber = Number(workDate.slice(-2));
    const selected = [
        TASK_TEMPLATES[dayNumber % TASK_TEMPLATES.length],
        TASK_TEMPLATES[(dayNumber + 1) % TASK_TEMPLATES.length]
    ];

    for (const template of selected) {
        try {
            await ChiefDirectorTask.create({
                ...template,
                assignee: director._id,
                createdBy: director._id,
                source: "system",
                templateKey: template.key,
                workDate,
                deadlineAt,
                history: [{
                    action: "Automatically generated",
                    note: `Daily task generated for ${workDate} (Asia/Kolkata).`,
                    by: director._id,
                    role: "system"
                }]
            });
            created += 1;
        } catch (err) {
            if (err.code !== 11000) throw err; // duplicate generation is safe
        }
    }

    return { created, workDate };
}

module.exports = { generateChiefDirectorDailyTasks, indiaDateKey, indiaDeadline, TASK_TEMPLATES };
