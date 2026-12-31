const express = require("express");
const router = express.Router();
const {
    registerUser,
    loginUser,
    changeChampionshipPassword
} = require("../controllers/authController");
const User = require("../models/User");

const { protect, authorize } = require("../middleware/authMiddleware");
/* REGISTER */
router.post("/register", registerUser);

/* LOGIN */
router.post("/login", loginUser);

/* CHAMPIONSHIP PASSWORD CHANGE */

router.put(
    "/change-championship-password",
    protect,
    authorize("student"),
    changeChampionshipPassword
);
router.get(
"/students",
async(req,res)=>{

try{

const students =
await User.find({
role:"student"
});

res.json(
students
);

}catch(err){

res.status(500).json({
message:"Server Error"
});

}

});

/* CREATE CHIEF DIRECTOR – FOUNDER ONLY */

router.post(
    "/create-chief-director",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { name, email, password } = req.body;

            if (!name || !email || !password) {
                return res.status(400).json({
                    message: "Name, email and password are required."
                });
            }

            if (password.length < 8) {
                return res.status(400).json({
                    message: "Password must contain at least 8 characters."
                });
            }

            const existingUser = await User.findOne({
                $or: [
                    { email: email.trim().toLowerCase() },
                    { role: "chief_director" }
                ]
            });

            if (existingUser) {
                return res.status(400).json({
                    message: "Chief Director account or email already exists."
                });
            }

            const chiefDirector = new User({
                name: name.trim(),
                email: email.trim().toLowerCase(),
                password,
                role: "chief_director"
            });

            await chiefDirector.save();

            res.status(201).json({
                message: "Chief Director account created successfully."
            });

        } catch (error) {
            console.error("CREATE CHIEF DIRECTOR ERROR:", error);

            res.status(500).json({
                message: "Unable to create Chief Director account."
            });
        }
    }
);
module.exports = router;