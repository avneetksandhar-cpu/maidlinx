export type DashboardPoint = { day: string; label: string; cents: number; bookings: number };

export type DashboardBooking = {
  id: string;
  time: string;
  customer: string;
  experience: string;
  venue: string;
  status: string;
};

export type DashboardVenueLead = {
  id: string;
  name: string;
  place: string;
  status: string;
  ago: string;
};

export type DashboardApplication = {
  id: string;
  name: string;
  status: string;
  ago: string;
};

export type DashboardAlert = { label: string; detail: string; href: string };

export type DashboardVenueRank = { name: string; bookings: number; cents: number };

export type AdminDashboard = {
  generatedOn: string;
  bookingsToday: number;
  revenueTodayCents: number;
  pendingApprovals: number;
  activeVenues: number;
  revenue: DashboardPoint[];
  bookings: DashboardBooking[];
  venueLeads: DashboardVenueLead[];
  applications: DashboardApplication[];
  alerts: DashboardAlert[];
  topVenues: DashboardVenueRank[];
  openMessages: number;
};

/** Andy reference home desk — live Neon counts + management rows. */
export type AdminHomeVenue = {
  id: string;
  name: string;
  location: string;
  status: "Active" | "Inactive";
  active: boolean;
  address?: string;
  website?: string;
  instagram?: string;
  description?: string;
  contactName?: string;
  phone?: string;
  businessEmail?: string;
  /** PDF multi-select tokens (see lib/admin/venue-categories.ts). */
  placeCategories?: string[];
  heroPhotoUrl?: string;
  /** Hero, or the newest event photo at this venue. */
  photoUrl?: string;
};

export type AdminHomeEvent = {
  id: string;
  name: string;
  venue: string;
  when: string;
  status: "Published" | "Draft" | "Archived";
  published: boolean;
  /** This event's photo, or its venue photo when the event has none. */
  photoUrl?: string;
};

export type AdminHomeBooking = {
  id: string;
  shortId: string;
  user: string;
  eventVenue: string;
  when: string;
  status: "Pending" | "Confirmed" | "Completed" | "Cancelled";
  rawStatus: string;
  confirmable: boolean;
  highlight: boolean;
};

export type AdminHomeUser = {
  id: string;
  name: string;
  email: string;
  status: "Active" | "Suspended";
  role: string;
};

export type AdminNotification = {
  id: string;
  label: string;
  detail: string;
  href: string;
  createdAt: string;
};

export type AdminHomeTodayBooking = {
  id: string;
  guest: string;
  eventVenue: string;
  when: string;
  partySize: number;
  status: "Pending" | "Confirmed" | "Completed" | "Cancelled";
};

export type AdminHomeTonight = {
  id: string;
  name: string;
  venue: string;
  startTime: string;
  bookedGuests: number;
  photoUrl: string;
};

export type AdminHome = {
  generatedOn: string;
  todayKey: string;
  todayBookings: AdminHomeTodayBooking[];
  tonight: AdminHomeTonight[];
  counts: {
    totalVenues: number;
    upcomingEvents: number;
    pendingBookings: number;
    activeUsers: number;
    /** PDF §1 additional KPIs — all Neon-backed. */
    totalBookings: number;
    upcomingBookings: number;
    totalCustomerPaymentsCents: number;
    platformRevenueCents: number;
    pendingRefunds: number;
    pendingVerifications: number;
  };
  venues: AdminHomeVenue[];
  events: AdminHomeEvent[];
  /** Next published events in America/New_York, soonest first. */
  upcoming: AdminHomeEvent[];
  bookings: AdminHomeBooking[];
  users: AdminHomeUser[];
  notifications: AdminNotification[];
  openMessages: number;
};
