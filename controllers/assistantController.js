const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const userModel = require('../models/Usermodels');

const SPECIALIZATION_KEYWORDS = [
  {
    name: 'Cardiology',
    keywords: [
      'cardiology', 'cardiologist', 'cardiac', 'heart', 'chest pain',
      'chest tightness', 'blood pressure', 'bp', 'hypertension', 'palpitation',
      'cholesterol', 'ecg'
    ],
    emergencyNote: true
  },
  {
    name: 'Neurology',
    keywords: [
      'neurology', 'neurologist', 'neuro', 'brain', 'headache', 'migraine',
      'nerve', 'seizure', 'stroke', 'dizziness', 'vertigo', 'numbness', 'memory'
    ],
    emergencyNote: false
  },
  {
    name: 'Dermatology',
    keywords: [
      'dermatology', 'dermatologist', 'derm', 'skin', 'rash', 'acne', 'pimple',
      'eczema', 'psoriasis', 'itching', 'itchy', 'allergy', 'hair loss',
      'dandruff', 'fungal', 'allergic'
    ],
    emergencyNote: false
  },
  {
    name: 'Orthopedics',
    keywords: [
      'orthopedics', 'orthopedic', 'ortho', 'bone', 'joint', 'knee', 'back pain',
      'spine', 'fracture', 'sprain', 'shoulder', 'muscle', 'arthritis', 'ligament',
      'neck pain'
    ],
    emergencyNote: false
  },
  {
    name: 'Pediatrics',
    keywords: [
      'pediatrics', 'pediatrician', 'pediatric', 'child', 'children', 'kid',
      'kids', 'baby', 'infant', 'toddler', 'newborn', 'vaccination', 'child illness'
    ],
    emergencyNote: false
  },
  {
    name: 'General Medicine',
    keywords: [
      'general medicine', 'general physician', 'general checkup', 'physician',
      'general', 'checkup', 'gp', 'fever', 'cold', 'cough', 'flu', 'viral',
      'stomach', 'throat', 'sore throat', 'weakness', 'fatigue', 'body ache',
      'nausea', 'vomiting', 'diarrhea', 'infection', 'diabetes', 'thyroid'
    ],
    emergencyNote: false
  }
];

const EMERGENCY_TERMS = [
  'chest pain', 'difficulty breathing', 'trouble breathing', 'shortness of breath',
  'heart attack', 'stroke', 'unconscious', 'severe bleeding', 'suicidal', 'emergency'
];

const DEFAULT_SUGGESTIONS_LOGGED_IN = [
  'Show my appointments',
  'Available doctors',
  'Next appointment',
  'How to book?',
  'Promo code'
];

const DEFAULT_SUGGESTIONS_GUEST = [
  'Available doctors',
  'Cardiology doctors',
  'Doctor fees',
  'How to book?',
  'Promo code'
];

const normalizeText = (value) => String(value || '').toLowerCase().trim();

const formatDoctorName = (doc) => {
  if (!doc) return 'Doctor';
  const full = `${doc.firstname || ''} ${doc.lastname || ''}`.trim();
  if (!full) return 'Doctor';
  return /^dr\.?\s/i.test(full) ? full : `Dr. ${full}`;
};

const formatCurrency = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num % 1 === 0 ? num : num.toFixed(2)}`;
};

const getValidClientDate = (clientDate) => {
  if (typeof clientDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(clientDate)) {
    return clientDate;
  }
  return new Date().toISOString().split('T')[0];
};

const getValidClientTime = (clientTime) => {
  if (typeof clientTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(clientTime)) {
    return clientTime;
  }
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

const toMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const first = timeStr.split('-')[0].trim();
  const match = first.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3] ? match[3].toLowerCase() : null;
  if (minutes > 59 || hours > 23) return null;
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

const addDays = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split('T')[0];
};

const getAppointmentStatus = (appt, nowDate, nowTime) => {
  if (!appt || !appt.date) return 'upcoming';
  const startMin = toMinutes(appt.time);
  const nowMin = toMinutes(nowTime);

  if (appt.date === nowDate && startMin !== null && nowMin !== null) {
    if (Math.abs(nowMin - startMin) <= 5) return 'joinable';
    return startMin < nowMin ? 'past' : 'upcoming';
  }
  if (appt.date < nowDate) return 'past';
  return 'upcoming';
};

const isDoctorAvailableAtTime = (doc, timeStr) => {
  const target = toMinutes(timeStr);
  const from = toMinutes(doc.timeFrom);
  const to = toMinutes(doc.timeTo);
  if (target === null || from === null || to === null) return false;
  if (from <= to) return target >= from && target <= to;
  return target >= from || target <= to;
};

const serializeDoctor = (doc) => ({
  _id: doc._id,
  name: formatDoctorName(doc),
  firstname: doc.firstname,
  lastname: doc.lastname,
  specialization: doc.specialization,
  experience: doc.experience,
  fees: doc.fees,
  timeFrom: doc.timeFrom,
  timeTo: doc.timeTo,
  contact: doc.contact,
  email: doc.email,
  image: doc.image,
  add_details: doc.add_details
});

const serializeAppointment = (appt, nowDate, nowTime) => ({
  _id: appt._id,
  doctorName: appt.doctor ? formatDoctorName(appt.doctor) : 'Assigned Doctor',
  specialization: appt.doctor?.specialization || appt.disease || 'General',
  patientName: `${appt.firstname || ''} ${appt.lastname || ''}`.trim(),
  date: appt.date,
  time: appt.time,
  disease: appt.disease || '',
  symptoms: appt.symptoms || '',
  paymentMode: appt.paymentMode,
  discount: appt.discount || 0,
  serviceCharge: appt.serviceCharge || 0,
  totalAmount: appt.totalAmount || 0,
  status: getAppointmentStatus(appt, nowDate, nowTime),
  joinUrl: `https://meet.jit.si/${appt._id}`
});

const sortAppointmentsChronologically = (appointments) =>
  [...appointments].sort((a, b) => {
    const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return (toMinutes(a.time) ?? 0) - (toMinutes(b.time) ?? 0);
  });

const extractRequestedTime = (text) => {
  const match12 = text.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (match12) {
    let h = Number(match12[1]);
    const min = match12[2] || '00';
    const mer = match12[3].toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  }
  const match24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (match24) {
    return `${String(match24[1]).padStart(2, '0')}:${match24[2]}`;
  }
  return null;
};

const extractRequestedDate = (text, nowDate) => {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  if (/\btomorrow\b/.test(text)) return addDays(nowDate, 1);
  if (/\btoday\b/.test(text)) return nowDate;
  if (/\byesterday\b/.test(text)) return addDays(nowDate, -1);
  return null;
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matchWord = (text, phrase) => {
  const escaped = escapeRegex(phrase.toLowerCase());
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
};

const findMatchingSpecializations = (text, dbSpecializations) => {
  const matched = new Set();
  for (const spec of SPECIALIZATION_KEYWORDS) {
    if (spec.keywords.some((kw) => matchWord(text, kw))) {
      matched.add(spec.name);
    }
  }
  for (const dbSpec of dbSpecializations) {
    if (dbSpec && matchWord(text, dbSpec)) {
      matched.add(dbSpec);
    }
  }
  return Array.from(matched);
};

const findMatchingDoctors = (text, doctors) => {
  const clean = text.replace(/\bdr\.?\s+/gi, ' ').trim();
  const hits = [];
  for (const doc of doctors) {
    const first = normalizeText(doc.firstname);
    const last = normalizeText(doc.lastname);
    const full = `${first} ${last}`.trim();
    const matchedFull = full.length >= 3 && matchWord(clean, full);
    const matchedFirst = first.length >= 3 && matchWord(clean, first);
    const matchedLast = last.length >= 3 && matchWord(clean, last);
    if (matchedFull || matchedFirst || matchedLast) {
      hits.push(doc);
    }
  }
  return hits;
};

const authRequiredResponse = ({ user, authInvalid, fallbackSuggestions }) => {
  if (authInvalid) {
    return {
      reply: 'Your login session appears to have expired or is invalid. Please log in again so I can securely check your appointments and billing details.',
      doctors: [],
      appointments: [],
      actions: [{ label: 'Log In', path: '/login' }],
      suggestions: ['Available doctors', 'Doctor fees', 'How to book?']
    };
  }
  if (!user) {
    return {
      reply: 'Please log in to view your personal appointment details, payment receipts, or video call status. Once signed in, I can look them up right away!\n\nIn the meantime, I can still help you browse available doctors, fees, specializations, and promo codes.',
      doctors: [],
      appointments: [],
      actions: [
        { label: 'Log In', path: '/login' },
        { label: 'View Doctors', path: '/DoctorList' }
      ],
      suggestions: fallbackSuggestions || DEFAULT_SUGGESTIONS_GUEST
    };
  }
  return null;
};

const buildLocalAssistantResponse = ({
  message,
  user,
  doctors,
  appointments,
  authInvalid,
  nowDate,
  nowTime
}) => {
  const text = normalizeText(message);
  const dbSpecializations = Array.from(
    new Set(doctors.map((d) => d.specialization).filter(Boolean))
  );
  const matchedSpecs = findMatchingSpecializations(text, dbSpecializations);
  const matchedDoctors = findMatchingDoctors(text, doctors);
  const hasEmergencyTerm = EMERGENCY_TERMS.some((term) => text.includes(term));
  const emergencyBanner = hasEmergencyTerm
    ? '\n\n⚠️ **Urgent Note:** If you or someone else is experiencing severe or life-threatening symptoms, please seek immediate emergency medical care or call local emergency services.'
    : '';

  const sortedAppts = sortAppointmentsChronologically(appointments);
  const upcomingAppts = sortedAppts.filter((a) => getAppointmentStatus(a, nowDate, nowTime) !== 'past');
  const pastAppts = sortedAppts.filter((a) => getAppointmentStatus(a, nowDate, nowTime) === 'past').reverse();
  const joinableAppts = sortedAppts.filter((a) => getAppointmentStatus(a, nowDate, nowTime) === 'joinable');

  const isGreeting = /^(hi|hii|hey|hello|helo|good morning|good afternoon|good evening|namaste|yo|hola)[!.?\s]*$/i.test(text);
  const wantsHelp = /\b(help|what can you do|options|menu|commands|guide|assist)\b/.test(text);

  const wantsAppointment = /\b(appointment|appointments|booking|bookings|booked|scheduled|schedule|visit|visits|consultation|consultations|my slot)\b/.test(text);
  const wantsNext = /\b(next|upcoming|soonest|nearest|future)\b/.test(text);
  const wantsPast = /\b(past|previous|history|old|completed|earlier)\b/.test(text);
  const wantsVideo = /\b(video|call|jitsi|join|meeting|link|online consultation)\b/.test(text);
  const wantsRescheduleOrCancel = /\b(reschedule|change date|postpone|cancel|delete|remove)\b/.test(text);
  const wantsPromo = /\b(promo|coupon|discount|offer|code|health100)\b/.test(text);
  const wantsPayment = /\b(pay|paid|payment|payments|bill|billing|receipt|invoice|total spent|how much|service charge|upi|netbanking|card)\b/.test(text);
  const wantsFee = /\b(fee|fees|cost|price|charge|charges|cheap|cheapest|affordable|lowest|expensive|highest)\b/.test(text);
  const wantsExperience = /\b(experience|experienced|senior|best|top|years)\b/.test(text);
  const wantsTimeOrAvail = /\b(available|availability|timing|timings|time|hours|open|morning|afternoon|evening|when)\b/.test(text);
  const wantsBookGuide = /\b(how to book|book an appointment|book appointment|new appointment|make appointment|want to book|need to book)\b/.test(text);
  const wantsDoctorWord = /\b(doctor|doctors|dr|specialist|specialists|physician|doc|docs|surgeon)\b/.test(text);
  const wantsContact = /\b(contact|support|helpdesk|feedback|email us|reach you|customer care|complaint)\b/.test(text);
  const wantsDoctorContact = (wantsDoctorWord || matchedDoctors.length > 0) && /\b(contact|phone|number|email|reach|call)\b/.test(text);
  const wantsProfile = /\b(profile|my account|who am i|my name|my email|account details)\b/.test(text);
  const wantsSettings = /\b(setting|settings|dark mode|theme|font|contrast|language|hindi)\b/.test(text);
  const wantsAddDoctor = /\b(add doctor|add a doctor|apply as doctor|register as doctor|become a doctor|join as doctor)\b/.test(text);
  const wantsAbout = /\b(about|know more|know us|features|what is this|platform)\b/.test(text);
  const wantsSpecializationsList = /\b(specialization|specializations|specialties|specialty|departments|department|categories)\b/.test(text);

  const requestedDate = extractRequestedDate(text, nowDate);
  const requestedTime = extractRequestedTime(text);
  const defaultSuggestions = user ? DEFAULT_SUGGESTIONS_LOGGED_IN : DEFAULT_SUGGESTIONS_GUEST;

  // 1. Greeting or help
  if (isGreeting || wantsHelp) {
    const firstName = user?.name ? ` ${user.name.split(' ')[0]}` : '';
    const apptLine = user
      ? `• **Your Appointments** — view upcoming (${upcomingAppts.length}), past (${pastAppts.length}), or joinable video calls`
      : '• **Your Appointments** — sign in to check bookings, payment totals, and video calls';
    return {
      reply: `Hello${firstName}! I'm your HealthCare AI Assistant. Here's how I can help:\n\n${apptLine}\n• **Doctors & Specialists** — browse ${doctors.length} doctor${doctors.length === 1 ? '' : 's'}, filter by specialty, fee, experience, or timing\n• **Booking & Payments** — step-by-step booking guide, accepted modes, and promo codes\n• **Navigation** — quick links to book, reschedule, view doctors, or contact support`,
      doctors: [],
      appointments: [],
      actions: user
        ? [
            { label: 'My Appointments', path: '/MyAppointments' },
            { label: 'View Doctors', path: '/DoctorList' },
            { label: 'Book Appointment', path: '/BookAppointment' }
          ]
        : [
            { label: 'View Doctors', path: '/DoctorList' },
            { label: 'Log In', path: '/login' }
          ],
      suggestions: defaultSuggestions
    };
  }

  // 2. Promo code / discounts
  if (wantsPromo) {
    return {
      reply: 'Use promo code **HEALTH100** on the Payment page to get **₹100 off** your consultation fee!\n\nPayment summary breakdown:\n• Doctor Consultation Fee\n• Discount: **-₹100** (with code `HEALTH100`)\n• Service Charge: **10%** of the doctor fee\n• Accepted Modes: **Card**, **UPI**, and **NetBanking**',
      doctors: [],
      appointments: [],
      actions: [{ label: 'Book Appointment', path: '/BookAppointment' }],
      suggestions: ['Doctor fees', 'How to book?', 'Available doctors']
    };
  }

  // 3. How to book guide
  if (wantsBookGuide) {
    return {
      reply: 'Booking an appointment takes 3 quick steps:\n\n1. **Personal Details** — enter your name, email, phone, age, and gender.\n2. **Health & Slot** — choose a specialization (Cardiology, Neurology, Dermatology, Orthopedics, Pediatrics, or General Medicine), add symptoms, date (today or later), and preferred time.\n3. **Select Doctor & Pay** — pick an available doctor matching that time slot, apply promo code **HEALTH100** if desired, and complete payment via Card, UPI, or NetBanking.',
      doctors: [],
      appointments: [],
      actions: [
        { label: 'Book Now', path: '/BookAppointment' },
        { label: 'View Doctors', path: '/DoctorList' }
      ],
      suggestions: ['Available doctors', 'Promo code', 'Show my appointments']
    };
  }

  // 4. Video call / join instructions
  if (wantsVideo && !wantsContact) {
    const authErr = authRequiredResponse({ user, authInvalid, fallbackSuggestions: DEFAULT_SUGGESTIONS_GUEST });
    if (authErr && !/\b(how|work|when)\b/.test(text)) {
      return {
        ...authErr,
        reply: `Video consultations run on **Jitsi Meet** and the **Join Video Call** button activates within **5 minutes** of your scheduled appointment start time.\n\n${authErr.reply}`
      };
    }

    if (joinableAppts.length > 0) {
      return {
        reply: `You have **${joinableAppts.length}** appointment${joinableAppts.length === 1 ? '' : 's'} ready to join right now! Click **Join Video Call** on the card below or open **My Appointments**.`,
        doctors: [],
        appointments: joinableAppts.map((a) => serializeAppointment(a, nowDate, nowTime)),
        actions: [{ label: 'My Appointments', path: '/MyAppointments' }],
        suggestions: ['Show my appointments', 'How to reschedule?', 'Available doctors']
      };
    }

    const nextAppt = upcomingAppts[0];
    if (nextAppt) {
      return {
        reply: `No video call is joinable right now (the button unlocks within **5 minutes** of the appointment start time).\n\nYour next scheduled consultation is with **${formatDoctorName(nextAppt.doctor)}** on **${nextAppt.date}** at **${nextAppt.time}**.`,
        doctors: [],
        appointments: [serializeAppointment(nextAppt, nowDate, nowTime)],
        actions: [{ label: 'My Appointments', path: '/MyAppointments' }],
        suggestions: ['Show my appointments', 'How to reschedule?', 'Book Appointment']
      };
    }

    return {
      reply: 'Video consultations use **Jitsi Meet**. The **Join Video Call** button on **My Appointments** becomes active within **5 minutes** of the scheduled start time.\n\nYou don’t have any upcoming appointments scheduled yet.',
      doctors: [],
      appointments: [],
      actions: [
        { label: 'Book Appointment', path: '/BookAppointment' },
        { label: 'My Appointments', path: '/MyAppointments' }
      ],
      suggestions: ['Available doctors', 'How to book?', 'Promo code']
    };
  }

  // 5. Reschedule or cancel appointment
  if (wantsRescheduleOrCancel) {
    const authErr = authRequiredResponse({ user, authInvalid });
    if (authErr) return authErr;

    const cards = upcomingAppts.slice(0, 3).map((a) => serializeAppointment(a, nowDate, nowTime));
    const reply = cards.length > 0
      ? `You can reschedule or delete any booking directly on the **My Appointments** page:\n• Click **Reschedule**, pick a new date, and press **Confirm**.\n• Click **Delete** to cancel/remove an appointment.\n\nHere ${cards.length === 1 ? 'is your upcoming appointment' : `are your ${cards.length} upcoming appointments`}:`
      : 'You can reschedule or delete appointments on the **My Appointments** page, though you currently have no upcoming bookings.';
    return {
      reply,
      doctors: [],
      appointments: cards,
      actions: [
        { label: 'Manage Appointments', path: '/MyAppointments' },
        { label: 'Book Appointment', path: '/BookAppointment' }
      ],
      suggestions: ['Show my appointments', 'Available doctors', 'How to book?']
    };
  }

  // 6. Payment history / billing / receipt
  if (wantsPayment && !wantsFee && !matchedDoctors.length) {
    if (!user && !authInvalid && /\b(accepted|modes|methods|how|service charge)\b/.test(text)) {
      return {
        reply: 'We accept **Card**, **UPI**, and **NetBanking**. Each booking includes the doctor fee plus a **10% service charge**, and promo code **HEALTH100** takes **₹100 off**.',
        doctors: [],
        appointments: [],
        actions: [{ label: 'Book Appointment', path: '/BookAppointment' }],
        suggestions: ['Doctor fees', 'Promo code', 'Available doctors']
      };
    }
    const authErr = authRequiredResponse({ user, authInvalid });
    if (authErr) return authErr;

    if (appointments.length === 0) {
      return {
        reply: 'You have no recorded payments yet because you haven’t booked any appointments. Accepted payment modes are **Card**, **UPI**, and **NetBanking** (use **HEALTH100** for ₹100 off).',
        doctors: [],
        appointments: [],
        actions: [{ label: 'Book Appointment', path: '/BookAppointment' }],
        suggestions: ['Available doctors', 'Doctor fees', 'Promo code']
      };
    }

    const totalSpent = appointments.reduce((sum, a) => sum + (Number(a.totalAmount) || 0), 0);
    const totalSaved = appointments.reduce((sum, a) => sum + (Number(a.discount) || 0), 0);
    const modeCounts = appointments.reduce((acc, a) => {
      if (a.paymentMode) acc[a.paymentMode] = (acc[a.paymentMode] || 0) + 1;
      return acc;
    }, {});
    const modesSummary = Object.entries(modeCounts)
      .map(([mode, count]) => `${mode} (${count})`)
      .join(', ');

    return {
      reply: `Here is your payment summary across **${appointments.length}** appointment${appointments.length === 1 ? '' : 's'}:\n\n• **Total Paid:** ${formatCurrency(totalSpent)}\n• **Total Discount Saved:** ${formatCurrency(totalSaved)}${modesSummary ? `\n• **Payment Modes Used:** ${modesSummary}` : ''}\n\nNote: Each booking adds a 10% service charge. Use code **HEALTH100** on your next visit for ₹100 off.`,
      doctors: [],
      appointments: sortedAppts.slice(-3).reverse().map((a) => serializeAppointment(a, nowDate, nowTime)),
      actions: [{ label: 'My Appointments', path: '/MyAppointments' }],
      suggestions: ['Show my appointments', 'Promo code', 'Book Appointment']
    };
  }

  // 7. User appointments (list / next / past / by date / by doctor)
  if (wantsAppointment || ((wantsNext || wantsPast || requestedDate) && !wantsDoctorWord && !matchedSpecs.length && !matchedDoctors.length)) {
    const authErr = authRequiredResponse({ user, authInvalid });
    if (authErr) return authErr;

    let filtered = sortedAppts;
    let heading = '';

    if (matchedDoctors.length > 0) {
      const doctorIds = new Set(matchedDoctors.map((d) => String(d._id)));
      filtered = filtered.filter((a) => a.doctor && doctorIds.has(String(a.doctor._id)));
      heading = `with ${matchedDoctors.map(formatDoctorName).join(', ')}`;
    }
    if (requestedDate) {
      filtered = filtered.filter((a) => a.date === requestedDate);
      heading = heading ? `${heading} on ${requestedDate}` : `on ${requestedDate}`;
    } else if (wantsPast) {
      filtered = pastAppts.filter((a) => filtered.includes(a));
      heading = heading ? `past ${heading}` : 'past';
    } else if (wantsNext) {
      filtered = upcomingAppts.filter((a) => filtered.includes(a)).slice(0, 1);
      heading = heading ? `next ${heading}` : 'next upcoming';
    } else if (/\bupcoming\b/.test(text)) {
      filtered = upcomingAppts.filter((a) => filtered.includes(a));
      heading = heading ? `upcoming ${heading}` : 'upcoming';
    }

    if (filtered.length === 0) {
      return {
        reply: heading
          ? `I couldn’t find any **${heading}** appointments on your account. You have **${sortedAppts.length}** total appointment${sortedAppts.length === 1 ? '' : 's'} (${upcomingAppts.length} upcoming, ${pastAppts.length} past).`
          : 'You don’t have any appointments booked yet. Would you like to browse our doctors or book one now?',
        doctors: [],
        appointments: [],
        actions: [
          { label: 'Book Appointment', path: '/BookAppointment' },
          { label: 'View Doctors', path: '/DoctorList' }
        ],
        suggestions: ['Show my appointments', 'Available doctors', 'How to book?']
      };
    }

    const displayList = filtered.slice(0, 5).map((a) => serializeAppointment(a, nowDate, nowTime));
    const moreNote = filtered.length > 5
      ? `\n\nShowing the first 5 of ${filtered.length}. Visit **My Appointments** to view all.`
      : '';
    const summaryLabel = heading
      ? `your **${heading}** appointment${filtered.length === 1 ? '' : 's'}`
      : `your **${filtered.length}** appointment${filtered.length === 1 ? '' : 's'} (${upcomingAppts.length} upcoming, ${pastAppts.length} past)`;

    return {
      reply: `Here ${filtered.length === 1 ? 'is' : 'are'} ${summaryLabel}:${moreNote}`,
      doctors: [],
      appointments: displayList,
      actions: [
        { label: 'My Appointments', path: '/MyAppointments' },
        { label: 'Book Another', path: '/BookAppointment' }
      ],
      suggestions: ['Payment summary', 'How to reschedule?', 'Join video call']
    };
  }

  // 8. Profile
  if (wantsProfile) {
    const authErr = authRequiredResponse({ user, authInvalid });
    if (authErr) return authErr;
    return {
      reply: `Here are your account details:\n\n• **Name:** ${user.name || 'N/A'}\n• **Email:** ${user.email || 'N/A'}\n• **Role:** Patient / User\n• **Appointments Booked:** ${appointments.length} (${upcomingAppts.length} upcoming)`,
      doctors: [],
      appointments: [],
      actions: [{ label: 'My Appointments', path: '/MyAppointments' }],
      suggestions: ['Show my appointments', 'Payment summary', 'Settings']
    };
  }

  // 9. Doctor contact specifically (before general Contact Us)
  if (wantsDoctorContact) {
    const targets = matchedDoctors.length > 0
      ? matchedDoctors
      : matchedSpecs.length > 0
        ? doctors.filter((d) => matchedSpecs.includes(d.specialization))
        : doctors.slice(0, 5);
    if (targets.length === 0) {
      return {
        reply: 'No matching doctors were found in our directory right now.',
        doctors: [],
        appointments: [],
        actions: [{ label: 'View Doctors', path: '/DoctorList' }],
        suggestions: ['Available doctors', 'Contact support']
      };
    }
    const lines = targets.map(
      (d) => `• **${formatDoctorName(d)}** (${d.specialization}): ${d.contact} | ${d.email}`
    );
    return {
      reply: `Here ${targets.length === 1 ? 'is the contact info' : 'are the contact details'} for our doctor${targets.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}`,
      doctors: targets.map(serializeDoctor),
      appointments: [],
      actions: [{ label: 'Book Appointment', path: '/BookAppointment' }],
      suggestions: ['Available doctors', 'Doctor fees', 'Book Appointment']
    };
  }

  // 10. Specific doctor lookup by name
  if (matchedDoctors.length > 0) {
    const lines = matchedDoctors.map(
      (d) =>
        `• **${formatDoctorName(d)}** — ${d.specialization}, ${d.experience} yrs exp, **${formatCurrency(d.fees)}**, timings **${d.timeFrom} - ${d.timeTo}**, contact ${d.contact}${d.add_details ? `\n  _${d.add_details}_` : ''}`
    );
    return {
      reply: `Here ${matchedDoctors.length === 1 ? 'are the details for' : 'are the matching doctors:'}\n\n${lines.join('\n')}`,
      doctors: matchedDoctors.map(serializeDoctor),
      appointments: [],
      actions: [
        { label: 'Book Appointment', path: '/BookAppointment' },
        { label: 'All Doctors', path: '/DoctorList' }
      ],
      suggestions: user
        ? [`My appointment with ${matchedDoctors[0].lastname || matchedDoctors[0].firstname}`, 'Available doctors', 'Promo code']
        : ['Available doctors', 'How to book?', 'Promo code']
    };
  }

  // 11. List of specializations
  if (wantsSpecializationsList) {
    if (dbSpecializations.length === 0) {
      return {
        reply: 'Our supported specializations are: Cardiology, Neurology, Dermatology, Orthopedics, Pediatrics, and General Medicine. No doctors are currently listed in the database.',
        doctors: [],
        appointments: [],
        actions: [{ label: 'Add Doctor', path: '/AddDoctor' }],
        suggestions: ['How to book?', 'Contact Us']
      };
    }
    const counts = dbSpecializations.map((spec) => {
      const c = doctors.filter((d) => d.specialization === spec).length;
      return `• **${spec}** — ${c} doctor${c === 1 ? '' : 's'}`;
    });
    return {
      reply: `Here are our available specializations:\n\n${counts.join('\n')}\n\nAsk me about any specialty (for example, "Cardiology doctors") to see profiles, fees, and timings!`,
      doctors: [],
      appointments: [],
      actions: [{ label: 'View Doctors', path: '/DoctorList' }],
      suggestions: dbSpecializations.slice(0, 3).map((s) => `${s} doctors`).concat(['Doctor fees'])
    };
  }

  // 12. Doctors by specialization / disease / symptom
  if (matchedSpecs.length > 0) {
    let matches = doctors.filter((d) =>
      matchedSpecs.some((spec) => normalizeText(d.specialization) === normalizeText(spec))
    );
    if (requestedTime) {
      matches = matches.filter((d) => isDoctorAvailableAtTime(d, requestedTime));
    }
    if (wantsFee) {
      matches = [...matches].sort((a, b) =>
        /\b(highest|expensive)\b/.test(text) ? b.fees - a.fees : a.fees - b.fees
      );
    } else if (wantsExperience) {
      matches = [...matches].sort((a, b) => b.experience - a.experience);
    }

    const specLabel = matchedSpecs.join(' / ');
    if (matches.length === 0) {
      const availSpecs = dbSpecializations.length > 0
        ? `Available specializations right now: **${dbSpecializations.join(', ')}**.`
        : 'No doctors are currently added to the system.';
      const timeNote = requestedTime ? ` at **${requestedTime}**` : '';
      return {
        reply: `I couldn’t find any **${specLabel}** doctors available${timeNote}. ${availSpecs}${emergencyBanner}`,
        doctors: [],
        appointments: [],
        actions: [
          { label: 'View All Doctors', path: '/DoctorList' },
          { label: 'Book Appointment', path: '/BookAppointment' }
        ],
        suggestions: ['Available doctors', 'Specializations', 'How to book?']
      };
    }

    return {
      reply: `I found **${matches.length}** **${specLabel}** doctor${matches.length === 1 ? '' : 's'}${requestedTime ? ` available at **${requestedTime}**` : ''}. _Please note: I help with doctor discovery and appointments, not medical diagnosis._${emergencyBanner}`,
      doctors: matches.slice(0, 6).map(serializeDoctor),
      appointments: [],
      actions: [
        { label: 'Book Appointment', path: '/BookAppointment' },
        { label: 'View All Doctors', path: '/DoctorList' }
      ],
      suggestions: ['Doctor fees', 'How to book?', 'Promo code']
    };
  }

  // 12b. Add Doctor (must precede generic doctor-word directory lookup)
  if (wantsAddDoctor) {
    return {
      reply: 'Doctors can be added on the **Add Doctor** page with their name, specialization, experience, contact, email, fees, available timings, details, and photo.',
      doctors: [],
      appointments: [],
      actions: [{ label: 'Add Doctor', path: '/AddDoctor' }],
      suggestions: ['Available doctors', 'Specializations']
    };
  }

  // 13. Doctor fees / cheapest / most experienced / timings / available now / all doctors
  if (wantsDoctorWord || wantsFee || wantsExperience || wantsTimeOrAvail) {
    if (doctors.length === 0) {
      return {
        reply: 'There are currently no doctors listed in our database. Once doctors are added via **Add Doctor**, I can share their profiles, fees, and timings here!',
        doctors: [],
        appointments: [],
        actions: [{ label: 'Add Doctor', path: '/AddDoctor' }],
        suggestions: ['How to book?', 'Promo code', 'Contact Us']
      };
    }

    let list = [...doctors];
    let intro = `We have **${doctors.length}** doctor${doctors.length === 1 ? '' : 's'} available in our directory:`;

    const checkAvailableNow = /\b(available now|open now|right now|currently available)\b/.test(text);
    const wantsMorning = /\bmorning\b/.test(text);
    const wantsAfternoon = /\bafternoon\b/.test(text);
    const wantsEvening = /\bevening\b/.test(text);

    if (checkAvailableNow || requestedTime) {
      const targetTime = checkAvailableNow ? nowTime : requestedTime;
      list = list.filter((d) => isDoctorAvailableAtTime(d, targetTime));
      if (list.length === 0) {
        return {
          reply: `No doctors are scheduled to be available at **${targetTime}**. Here are all doctors and their timings so you can pick the best slot:`,
          doctors: doctors.slice(0, 5).map(serializeDoctor),
          appointments: [],
          actions: [{ label: 'View All Doctors', path: '/DoctorList' }],
          suggestions: ['Book Appointment', 'Doctor fees', 'Specializations']
        };
      }
      intro = `These **${list.length}** doctor${list.length === 1 ? '' : 's'} ${list.length === 1 ? 'is' : 'are'} available at **${targetTime}**:`;
    } else if (wantsMorning) {
      list = list.filter((d) => {
        const from = toMinutes(d.timeFrom);
        return from !== null && from < 12 * 60;
      });
      intro = `Doctors with **morning** availability (${list.length}):`;
    } else if (wantsAfternoon) {
      list = list.filter((d) => {
        const from = toMinutes(d.timeFrom);
        const to = toMinutes(d.timeTo);
        return from !== null && to !== null && from < 17 * 60 && to >= 12 * 60;
      });
      intro = `Doctors with **afternoon** availability (${list.length}):`;
    } else if (wantsEvening) {
      list = list.filter((d) => {
        const to = toMinutes(d.timeTo);
        return to !== null && to >= 17 * 60;
      });
      intro = `Doctors with **evening** availability (${list.length}):`;
    } else if (wantsFee) {
      const desc = /\b(highest|expensive|most expensive)\b/.test(text);
      list.sort((a, b) => (desc ? b.fees - a.fees : a.fees - b.fees));
      const minFee = list[0]?.fees;
      intro = desc
        ? 'Here are our doctors sorted by **highest consultation fee first**:'
        : `Here are our doctors sorted by **lowest consultation fee first** (starting from **${formatCurrency(minFee)}**). Tip: apply **HEALTH100** for ₹100 off!`;
    } else if (wantsExperience) {
      list.sort((a, b) => b.experience - a.experience);
      intro = 'Here are our **most experienced doctors**:';
    } else if (wantsTimeOrAvail && !wantsDoctorWord) {
      intro = 'Here are the **consultation timings** for our doctors:';
    }

    const shown = list.slice(0, 6);
    const extraNote = list.length > 6
      ? `\n\nShowing ${shown.length} of ${list.length} doctors. Open **View Doctors** to see everyone.`
      : '';

    return {
      reply: `${intro}${extraNote}`,
      doctors: shown.map(serializeDoctor),
      appointments: [],
      actions: [
        { label: 'View All Doctors', path: '/DoctorList' },
        { label: 'Book Appointment', path: '/BookAppointment' }
      ],
      suggestions: ['Specializations', 'Most experienced doctor', 'Show my appointments']
    };
  }

  // 14. Contact / Settings / Add Doctor / About
  if (wantsContact) {
    return {
      reply: 'Need help from our team? Send us a message through the **Contact Us** page and our team will respond within **24 hours**.',
      doctors: [],
      appointments: [],
      actions: [{ label: 'Contact Us', path: '/ContactUs' }],
      suggestions: ['Available doctors', 'Show my appointments', 'How to book?']
    };
  }

  if (wantsSettings) {
    return {
      reply: 'You can customize **Dark Mode**, **Font Size** (Small / Default / Large), **High Contrast**, and **Language** (English / हिन्दी) on the **Settings** page.',
      doctors: [],
      appointments: [],
      actions: [{ label: 'Open Settings', path: '/Settings' }],
      suggestions: ['Available doctors', 'Show my appointments', 'Contact Us']
    };
  }

  if (wantsAbout) {
    return {
      reply: '**HealthCare** is a smart appointment booking platform featuring:\n• Certified doctors across multiple specialties\n• Simple 3-step appointment booking & rescheduling\n• Integrated payments with promo code **HEALTH100** (₹100 off)\n• Secure **Jitsi Meet** video consultations\n• 24/7 support via Contact Us',
      doctors: [],
      appointments: [],
      actions: [
        { label: 'Know More', path: '/knowUsMore' },
        { label: 'Book Appointment', path: '/BookAppointment' }
      ],
      suggestions: ['Available doctors', 'How to book?', 'Promo code']
    };
  }

  // 15. General fallback
  if (hasEmergencyTerm) {
    return {
      reply: `I'm here to help with doctor listings and appointment details, not medical emergencies.${emergencyBanner}\n\nFor non-emergency care, I can show you available specialists or help you book an appointment.`,
      doctors: doctors.slice(0, 3).map(serializeDoctor),
      appointments: [],
      actions: [
        { label: 'Book Appointment', path: '/BookAppointment' },
        { label: 'View Doctors', path: '/DoctorList' }
      ],
      suggestions: defaultSuggestions
    };
  }

  return {
    reply: `I can help you find **doctors** (by specialty, name, fee, experience, or timing), check **your appointments**, share **video call & payment details**, or walk you through **booking** and **promo codes**.\n\nTry one of the quick options below, or ask something like *"Cardiology doctors"* or *"When is my next appointment?"*.`,
    doctors: [],
    appointments: [],
    actions: [
      { label: 'View Doctors', path: '/DoctorList' },
      { label: 'Book Appointment', path: '/BookAppointment' }
    ],
    suggestions: defaultSuggestions
  };
};

const tryOpenAIResponse = async ({
  message,
  history,
  user,
  doctors,
  appointments,
  localResult,
  nowDate,
  nowTime
}) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const doctorContext = doctors.slice(0, 30).map((d) => ({
    name: formatDoctorName(d),
    specialization: d.specialization,
    experienceYears: d.experience,
    feesINR: d.fees,
    timeFrom: d.timeFrom,
    timeTo: d.timeTo,
    contact: d.contact,
    email: d.email,
    details: d.add_details
  }));

  const appointmentContext = user
    ? appointments.slice(0, 20).map((a) => ({
        doctor: a.doctor ? formatDoctorName(a.doctor) : 'Unknown',
        specialization: a.doctor?.specialization || a.disease,
        patient: `${a.firstname} ${a.lastname}`.trim(),
        date: a.date,
        time: a.time,
        symptoms: a.symptoms,
        paymentMode: a.paymentMode,
        discountINR: a.discount,
        totalAmountINR: a.totalAmount,
        status: getAppointmentStatus(a, nowDate, nowTime)
      }))
    : null;

  const systemPrompt = [
    'You are the HealthCare AI Assistant for a doctor appointment booking web app.',
    'Answer strictly using the live database context provided below. Never invent doctors, fees, timings, or appointments.',
    'If the user is not logged in and asks for personal appointments, tell them to log in.',
    'Do not diagnose illnesses or prescribe medications; recommend consulting a qualified doctor and urgent emergency care for severe symptoms.',
    'App facts: 3-step booking on /BookAppointment; promo code HEALTH100 gives ₹100 off; service charge is 10% of doctor fee; payment modes: Card, UPI, NetBanking; Jitsi video call button unlocks within 5 minutes of scheduled start time on /MyAppointments; reschedule/cancel is on /MyAppointments; contact form is on /ContactUs.',
    'Keep answers concise, friendly, and clear.',
    `Current local date/time: ${nowDate} ${nowTime}.`,
    `User status: ${user ? `Logged in as ${user.name}` : 'Not logged in'}.`,
    `Available doctors JSON: ${JSON.stringify(doctorContext)}`,
    appointmentContext ? `User appointments JSON: ${JSON.stringify(appointmentContext)}` : 'User appointments: unavailable (not logged in).'
  ].join('\n');

  const sanitizedHistory = Array.isArray(history)
    ? history
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .slice(-6)
        .map((h) => ({ role: h.role, content: h.content.slice(0, 500) }))
    : [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...sanitizedHistory,
          { role: 'user', content: message }
        ],
        temperature: 0.3,
        max_tokens: 450
      }),
      signal: controller.signal
    });

    if (!response.ok) return null;
    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content?.trim();
    if (!reply) return null;

    return {
      ...localResult,
      reply,
      source: 'openai'
    };
  } catch (err) {
    console.warn('Assistant LLM fallback:', err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const optionalAuth = (req, _res, next) => {
  const authHeader = req.headers.authorization;
  req.userId = null;
  req.authInvalid = false;

  if (!authHeader) return next();

  const parts = authHeader.split(' ');
  const token = parts.length === 2 && /^Bearer$/i.test(parts[0]) ? parts[1] : null;
  if (!token || token === 'null' || token === 'undefined') {
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_KEY);
    req.userId = decoded.id;
  } catch (_err) {
    req.authInvalid = true;
  }
  return next();
};

const loadContext = async (userId) => {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error('Database connection is not ready');
    err.code = 'DB_NOT_READY';
    throw err;
  }

  const doctors = await Doctor.find({}).lean();
  let user = null;
  let appointments = [];

  if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    const [foundUser, foundAppointments] = await Promise.all([
      userModel.findById(userId).select('name email').lean(),
      Appointment.find({ userId })
        .populate('doctor', 'firstname lastname specialization fees timeFrom timeTo contact email image add_details')
        .lean()
    ]);
    user = foundUser;
    appointments = foundAppointments || [];
  }

  return { user, doctors: doctors || [], appointments };
};

const getAssistantMetaController = async (req, res) => {
  try {
    let user = null;
    let doctorCount = 0;
    let specializations = [];

    if (mongoose.connection.readyState === 1) {
      const [docs, foundUser] = await Promise.all([
        Doctor.find({}).select('specialization').lean(),
        req.userId && mongoose.Types.ObjectId.isValid(req.userId)
          ? userModel.findById(req.userId).select('name email').lean()
          : null
      ]);
      doctorCount = docs.length;
      specializations = Array.from(new Set(docs.map((d) => d.specialization).filter(Boolean)));
      user = foundUser;
    }

    return res.status(200).json({
      success: true,
      authenticated: Boolean(user),
      userName: user?.name || null,
      doctorCount,
      specializations,
      llmEnabled: Boolean(process.env.OPENAI_API_KEY),
      suggestions: user ? DEFAULT_SUGGESTIONS_LOGGED_IN : DEFAULT_SUGGESTIONS_GUEST
    });
  } catch (error) {
    console.error('Assistant info error:', error);
    return res.status(200).json({
      success: true,
      authenticated: false,
      userName: null,
      doctorCount: 0,
      specializations: [],
      llmEnabled: false,
      suggestions: DEFAULT_SUGGESTIONS_GUEST
    });
  }
};

const chatController = async (req, res) => {
  try {
    const rawMessage = req.body?.message;
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';

    if (!message) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a message.'
      });
    }

    if (message.length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Message is too long (maximum 1000 characters).'
      });
    }

    const nowDate = getValidClientDate(req.body?.clientDate);
    const nowTime = getValidClientTime(req.body?.clientTime);

    const { user, doctors, appointments } = await loadContext(req.userId);

    const localResult = buildLocalAssistantResponse({
      message,
      user,
      doctors,
      appointments,
      authInvalid: req.authInvalid,
      nowDate,
      nowTime
    });

    const llmResult = await tryOpenAIResponse({
      message,
      history: req.body?.history,
      user,
      doctors,
      appointments,
      localResult,
      nowDate,
      nowTime
    });

    const finalResult = llmResult || { ...localResult, source: 'assistant' };

    return res.status(200).json({
      success: true,
      ...finalResult
    });
  } catch (error) {
    console.error('Assistant chat error:', error);
    if (error.code === 'DB_NOT_READY') {
      return res.status(503).json({
        success: false,
        message: 'Database is currently unavailable. Please try again in a moment.'
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Something went wrong while processing your question.'
    });
  }
};

module.exports = {
  optionalAuth,
  getAssistantMetaController,
  chatController,
  // Exported for unit testing
  buildLocalAssistantResponse,
  getAppointmentStatus,
  isDoctorAvailableAtTime,
  formatDoctorName
};
