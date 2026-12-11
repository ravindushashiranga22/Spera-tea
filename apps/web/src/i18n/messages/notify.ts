/** Notification bell, live-connection status and the pending sign-ups banner. */

const en = {
  notify: {
    notifications: "Notifications",
    unread: (n: number) => `Notifications, ${n} unread`,
    view: "View",
    soundOff: "Turn notification sound off",
    soundOn: "Turn notification sound on",
    soundIsOn: "Sound on",
    soundIsOff: "Sound off",
    markAllRead: "Mark all as read",
    unreadDot: "Unread",
    loading: "Loading…",
    loadFailed: "Couldn't load notifications.",
    caughtUp: "You're all caught up.",
    reconnecting: "Reconnecting…",
    pendingBanner: (n: number) => (n === 1 ? "1 new account is waiting for your approval." : `${n} new accounts are waiting for your approval.`),
    review: "Review",
  },
}

export type NotifyMessages = typeof en

const si: NotifyMessages = {
  notify: {
    notifications: "දැනුම්දීම්",
    unread: (n) => `දැනුම්දීම්, නොකියවූ ${n}ක්`,
    view: "බලන්න",
    soundOff: "දැනුම්දීම් ශබ්දය අක්‍රීය කරන්න",
    soundOn: "දැනුම්දීම් ශබ්දය සක්‍රීය කරන්න",
    soundIsOn: "ශබ්දය සක්‍රීයයි",
    soundIsOff: "ශබ්දය අක්‍රීයයි",
    markAllRead: "සියල්ල කියවූ ලෙස සලකුණු කරන්න",
    unreadDot: "නොකියවූ",
    loading: "පූරණය වෙමින්…",
    loadFailed: "දැනුම්දීම් පූරණය කළ නොහැකි විය.",
    caughtUp: "ඔබ සියල්ල බලා ඇත.",
    reconnecting: "නැවත සම්බන්ධ වෙමින්…",
    pendingBanner: (n) => `නව ගිණුම් ${n}ක් ඔබගේ අනුමැතිය බලාපොරොත්තුවෙන් සිටී.`,
    review: "පරීක්ෂා කරන්න",
  },
}

const ta: NotifyMessages = {
  notify: {
    notifications: "அறிவிப்புகள்",
    unread: (n) => `அறிவிப்புகள், ${n} படிக்காதவை`,
    view: "பார்",
    soundOff: "அறிவிப்பு ஒலியை அணை",
    soundOn: "அறிவிப்பு ஒலியை இயக்கு",
    soundIsOn: "ஒலி இயக்கத்தில்",
    soundIsOff: "ஒலி அணைக்கப்பட்டது",
    markAllRead: "அனைத்தையும் படித்ததாகக் குறி",
    unreadDot: "படிக்காதது",
    loading: "ஏற்றுகிறது…",
    loadFailed: "அறிவிப்புகளை ஏற்ற முடியவில்லை.",
    caughtUp: "எல்லாவற்றையும் பார்த்துவிட்டீர்கள்.",
    reconnecting: "மீண்டும் இணைக்கிறது…",
    pendingBanner: (n) => `${n} புதிய கணக்கு(கள்) உங்கள் ஒப்புதலுக்காகக் காத்திருக்கின்றன.`,
    review: "சரிபார்",
  },
}

export const notify = { en, si, ta }
