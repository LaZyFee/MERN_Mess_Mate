import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import User from "../models/User.js";

// Environment is loaded exactly once, in app.js (which imports this module), and
// that loader is test-aware: with NODE_ENV=test it reads the empty `.env.test`
// placeholder instead of a developer's real `.env`. Do NOT call dotenv here — a
// path-less configDotenv() would re-load `.env` and leak dev/prod credentials
// into test runs.

if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    console.error("Google OAuth configuration is missing!");
    throw new Error("Google OAuth configuration is missing.");
}

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "/api/users/auth/google/callback",
    state: true,
}, async (accessToken, refreshToken, profile, done) => {
    try {
        let user = await User.findOne({ googleId: profile.id });
        if (!user) {
            user = await User.create({
                googleId: profile.id,
                email: profile.emails[0].value,
                name: profile.displayName,
                profilePic: profile.photos[0].value,
                username: profile.displayName,
            });
        }
        done(null, user);
    } catch (error) {
        done(error, null);
    }
}));

passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
    const user = await User.findById(id);
    done(null, user);
});