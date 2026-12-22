// Set SMTP_URL (for example smtps://user:pass@smtp.example.com) and MAIL_FROM to send real codes.
const hasMail = () => Boolean(process.env.SMTP_URL && process.env.MAIL_FROM);

async function sendCode(to, code) {
  const nodemailer = require('nodemailer');
  await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `${code} is your Ghar Ka Khana code`,
    text: `Your sign-in code is ${code}. It works for 10 minutes. If you did not ask for it, ignore this email.`,
  });
}
module.exports = { hasMail, sendCode };
