const Notification = require("../models/FeedbackNotification");
const { publish } = require("./feedbackEvents");

async function notify(recipient, actor, target, kind, enabled = true) {
  if (!recipient || String(recipient) === String(actor)) return;
  const filter = { recipient, actor, target, kind };
  const result = enabled
    ? await Notification.updateOne(
        filter,
        { $setOnInsert: { ...filter, read: false } },
        { upsert: true, timestamps: false },
      )
    : await Notification.deleteOne(filter);
  if (result.upsertedCount || result.deletedCount)
    publish("inbox:" + recipient);
}

async function removeTarget(target) {
  const recipients = await Notification.distinct("recipient", { target });
  await Notification.deleteMany({ target });
  for (const recipient of recipients) publish("inbox:" + recipient);
}

// The comment or vote has already been saved. A notification failure must not
// make the client retry that write and create duplicate replies.
async function deliver(task) {
  try {
    await task;
  } catch (error) {
    console.error("Feedback notification failed", error.message);
  }
}

module.exports = { notify, removeTarget, deliver };
