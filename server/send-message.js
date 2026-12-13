// Agency tool: post a message to a customer's account so it shows up in their notification bell.
// Use it after emailing or chatting with a customer, so they also see it on the site.
//
//   npm run message -- <customer email> "<subject>" "<message>" [--chat] [--from "Agent name"]
//
// Examples:
//   npm run message -- ana@example.com "Your visa documents" "We emailed you the checklist."
//   npm run message -- ana@example.com "Hotel upgrade" "Good news, you're upgraded!" --chat --from "Mika (GlobeTrek)"
import { q } from "./db.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return null;
  const [, value] = args.splice(i, 2);
  return value ?? "";
};
const chat = args.includes("--chat");
if (chat) args.splice(args.indexOf("--chat"), 1);
const from = flag("--from")?.trim() || "GlobeTrek Booking";

const [email, subject, body] = args.map((a) => String(a).trim());
if (!email || !subject || !body) {
  console.error('Usage: npm run message -- <customer email> "<subject>" "<message>" [--chat] [--from "Agent name"]');
  process.exit(1);
}

const user = q.userByEmail.get(email.toLowerCase());
if (!user) {
  console.error(`No GlobeTrek account uses ${email}. The customer needs to sign up first.`);
  process.exit(1);
}

q.insertMessage.run(user.id, chat ? "chat" : "email", from.slice(0, 80), subject.slice(0, 120), body.slice(0, 2000));
console.log(`Sent ${chat ? "chat" : "email"} notice to ${user.first_name} ${user.last_name} <${user.email}>.`);
