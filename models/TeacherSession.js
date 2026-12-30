const mongoose = require("mongoose");

const teacherSessionSchema = new mongoose.Schema({

teacher:{
type: mongoose.Schema.Types.ObjectId,
ref:"User",
required:true
},

schedule: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "TeacherStudentSchedule"
},
className:String,

subject:String,

sessionType: {
    type: String,
    enum: ["Regular", "Compensation"],
    default: "Regular"
},

date:{
type:Date,
required:true
},

startTime:String,
endTime:String,

attendanceOpenTime:String,

status:{
type:String,
enum:["Pending","Present","Late","Absent"],
default:"Pending"
},

lateMinutes:{
type:Number,
default:0
},

compensationStatus:{
type:String,
default:"Pending"
},
compensationMinutes:{
type:Number,
default:0
},

meetingLink: String,

spaceName: {
    type: String,
    default: ""
},

meetingCreatedAt: {
    type: Date,
    default: null
},

meetingExpiresAt: {
    type: Date,
    default: null
},

// Students assigned to this specific class
assignedStudents: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "User"
}],
joinedStudents:[
{
student:{
type:mongoose.Schema.Types.ObjectId,
ref:"User"
},

joinedAt:Date,

leftAt:Date,

duration:{
type:Number,
default:0
},

rejoinedCount:{
type:Number,
default:0
},

networkDisconnectTime:{
type:Number,
default:0
},

isOnline:{
type:Boolean,
default:true
}

}
],
joinBufferMinutes:{
type:Number,
default:10
},

lateJoinRequests:[
{
student:{
type:mongoose.Schema.Types.ObjectId,
ref:"User"
},
approved:{
type:Boolean,
default:false
}
}
],

attendanceMarkedAt:Date,

// ===============================
// LIVE CLASS SESSION
// ===============================

ssessionId: String,

teacherName: String,

periodId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "PeriodAssignment"
},

chapter: String,

day: String,

period: String,


scheduledStart: String,

scheduledEnd: String,

teacherJoined: Date,

teacherLeft: Date,

teacherLateBy: Number,

teacherDuration: Number,

teacherRejoinedCount: {
    type: Number,
    default: 0
},

teacherNetworkDisconnectTime: {
    type: Number,
    default: 0
},

classStarted: Date,

classEnded: Date,

actualClassDuration: Number

},{timestamps:true});


// Prevent duplicate regular sessions for the same schedule and date.
teacherSessionSchema.index(
    {
        schedule: 1,
        date: 1,
        sessionType: 1
    },
    {
        unique: true,
        partialFilterExpression: {
            schedule: { $type: "objectId" },
            sessionType: "Regular"
        }
    }
);

module.exports = mongoose.model("TeacherSession", teacherSessionSchema);