// Meals tab translations (EN ↔ BN) — keys added by the Meals redesign.
// Namespace is "meals" (not "meal") so it matches the `meals.*` keys that
// `translate()` / `useT()` already look up; this file only adds new keys.
import { registerDictionary } from "@/lib/i18n/registry";

registerDictionary("en", "meals", {
    // Today view
    closesAt: "Entries close at {hour}:00",
    unsaved: "Unsaved changes",
    notSet: "Not set",
    clearSlot: "Clear {slot}",

    // Month grid
    total: "Total",

    // Guest meals
    guests: "Guest meals",
    addGuest: "Add guest meal",
    guestAdded: "Guest meal added",
    guestName: "Guest name",
    guestFallback: "Guest",
    eventPool: "Event pool",
    poolIndividual: "Individual — host pays",
    poolUniversal: "Universal — shared pool",
    poolHost: "Host pays",
    poolShared: "Shared pool",
    noGuests: "No guest meals this month.",

    // Owner tools
    absence: "Absence window",
    bulkEntry: "Bulk entry",
    entriesJson: "Entries JSON",
    apply: "Apply",
    previewFirst: "Preview first, then apply.",
    previewReady: "Preview ready",
    previewCount: "{count} entries",
    previewStale: "Inputs changed — preview again before applying.",
    invalidRange: "Pick a start date, an end date and at least one slot.",
    jsonArray: "Bulk entries must be a JSON array.",
    // Bulk entry portion selector / offline fallback
    portions: "Portions",
    slotLabel: "Slot",
    localAdd: "Added locally — backend unreachable, syncs on reconnect.",
    localPreview: "Backend unreachable — local preview only.",
});

registerDictionary("bn", "meals", {
    // Today view
    closesAt: "{hour}:00 টায় এন্ট্রি বন্ধ হবে",
    unsaved: "অসংরক্ষিত পরিবর্তন",
    notSet: "সেট করা হয়নি",
    clearSlot: "{slot} মুছে ফেলুন",

    // Month grid
    total: "মোট",

    // Guest meals
    guests: "অতিথি খাবার",
    addGuest: "অতিথি খাবার যোগ করুন",
    guestAdded: "অতিথি খাবার যোগ হয়েছে",
    guestName: "অতিথির নাম",
    guestFallback: "অতিথি",
    eventPool: "ইভেন্ট পুল",
    poolIndividual: "ব্যক্তিগত — হোস্ট দেবে",
    poolUniversal: "সবার জন্য — শেয়ার্ড পুল",
    poolHost: "হোস্ট দেবে",
    poolShared: "শেয়ার্ড পুল",
    noGuests: "এই মাসে কোনো অতিথি খাবার নেই।",

    // Owner tools
    absence: "অনুপস্থিতির সময়কাল",
    bulkEntry: "বাল্ক এন্ট্রি",
    entriesJson: "এন্ট্রি JSON",
    apply: "প্রয়োগ করুন",
    previewFirst: "আগে প্রিভিউ দেখুন, তারপর প্রয়োগ করুন।",
    previewReady: "প্রিভিউ তৈরি",
    previewCount: "{count}টি এন্ট্রি",
    previewStale: "ইনপুট বদলেছে — প্রয়োগের আগে আবার প্রিভিউ দেখুন।",
    invalidRange: "শুরুর তারিখ, শেষ তারিখ এবং অন্তত একটি স্লট বেছে নিন।",
    jsonArray: "বাল্ক এন্ট্রি অবশ্যই JSON অ্যারে হতে হবে।",
    // Bulk entry portion selector / offline fallback
    portions: "পরিমাণ",
    slotLabel: "স্লট",
    localAdd: "স্থানীয়ভাবে সংরক্ষিত — সার্ভারের সাথে সংযোগ নেই, অনলাইনে ফিরে এলে সিঙ্ক হবে।",
    localPreview: "সার্ভারের সাথে সংযোগ নেই — শুধু স্থানীয় প্রিভিউ দেখানো হচ্ছে।",
});