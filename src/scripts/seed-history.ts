import { ObjectId, type Db, type Document } from "mongodb"
import { refreshPackageRating } from "../services/reviews.js"

// Demo customers and a few months of bookings, so dashboards, ratings and testimonials have data.
export const demoCustomers = [
  { key: "farhan", name: "Farhan Ahmed", email: "customer.demo@example.com", phone: "+880 1711 000111" },
  { key: "sadia", name: "Sadia Islam", email: "sadia.islam@example.com", phone: "+880 1912 448210" },
  { key: "tanvir", name: "Tanvir Kabir", email: "tanvir.kabir@example.com", phone: "+880 1715 302917" },
  { key: "rumana", name: "Rumana Chowdhury", email: "rumana.chowdhury@example.com", phone: "+880 1819 774035" },
  { key: "imran", name: "Imran Hossain", email: "imran.hossain@example.com", phone: "+880 1611 520388" },
]

type HistorySeed = {
  key: string
  customer: string
  pkg: string
  eventType: string
  guests: number
  day: number // event date relative to the day the seed runs
  time: string
  location: string
  status: "Pending" | "Confirmed" | "Preparation" | "In Progress" | "Completed" | "Rejected" | "Cancelled"
  paid?: boolean
  note?: string
  review?: { rating: number; comment: string }
}

const history: HistorySeed[] = [
  {
    key: "h01", customer: "farhan", pkg: "Birthday Party Combo", eventType: "Birthday", guests: 45, day: -160, time: "17:00",
    location: "House 12, Road 5, Dhanmondi, Dhaka", status: "Completed", paid: true,
    review: { rating: 5, comment: "My son's 8th birthday. The chicken fry and pasta were gone in twenty minutes and the setup was done before guests arrived." },
  },
  {
    key: "h02", customer: "sadia", pkg: "Shahi Kacchi Wedding Feast", eventType: "Wedding", guests: 220, day: -140, time: "13:00",
    location: "Lakeshore Convention Hall, Gulshan 1, Dhaka", status: "Completed", paid: true,
    review: { rating: 5, comment: "Kacchi for 220 guests and every plate came out hot. The serving team kept the line moving the whole time." },
  },
  {
    key: "h03", customer: "tanvir", pkg: "Conference Buffet", eventType: "Corporate", guests: 80, day: -120, time: "13:30",
    location: "Level 9, Navana Tower, Gulshan Avenue, Dhaka", status: "Completed", paid: true,
    review: { rating: 4, comment: "Good buffet for our annual meeting and lunch was on time. Dessert ran a little short near the end." },
  },
  {
    key: "h04", customer: "rumana", pkg: "Rooftop BBQ Night", eventType: "Outdoor Event", guests: 70, day: -100, time: "19:30",
    location: "Rooftop, House 44, Road 11, Banani, Dhaka", status: "Completed", paid: true,
    review: { rating: 5, comment: "The live grill was the best part of the night. The crew cleaned the whole roof before they left." },
  },
  {
    key: "h05", customer: "imran", pkg: "Office Lunch Box", eventType: "Corporate", guests: 60, day: -85, time: "13:00",
    location: "Plot 7, Block B, Bashundhara R/A, Dhaka", status: "Completed", paid: true,
    review: { rating: 4, comment: "Boxes were packed well and labelled by diet. We now order these for our monthly town hall." },
  },
  {
    key: "h06", customer: "farhan", pkg: "Eid Dawat Roast Polao", eventType: "Family Gathering", guests: 50, day: -70, time: "14:00",
    location: "House 12, Road 5, Dhanmondi, Dhaka", status: "Completed", paid: true,
    review: { rating: 5, comment: "The roast polao tasted like home cooking. My parents asked for the caterer's number after lunch." },
  },
  {
    key: "h07", customer: "sadia", pkg: "Holud Night Curry Spread", eventType: "Wedding", guests: 120, day: -55, time: "20:00",
    location: "Community Center, Sector 7, Uttara, Dhaka", status: "Completed", paid: true,
    review: { rating: 4, comment: "Food was great and the jilapi was a hit. They arrived thirty minutes late but had everything ready in time." },
  },
  {
    key: "h08", customer: "tanvir", pkg: "Plated Reception Dinner", eventType: "Corporate", guests: 90, day: -40, time: "20:00",
    location: "Banquet Hall, Road 2, Gulshan 2, Dhaka", status: "Completed", paid: true,
    review: { rating: 5, comment: "Plated service looked very professional for our client dinner and the portions were right." },
  },
  {
    key: "h09", customer: "rumana", pkg: "Evening Snacks and Tea", eventType: "Family Gathering", guests: 35, day: -28, time: "17:30",
    location: "Flat 6B, Road 27, Mohammadpur, Dhaka", status: "Completed", paid: true,
    review: { rating: 3, comment: "Snacks were fine and the tea was good. The singara could have been warmer." },
  },
  {
    key: "h10", customer: "farhan", pkg: "Rooftop BBQ Night", eventType: "Outdoor Event", guests: 60, day: -15, time: "19:00",
    location: "Rooftop, House 12, Road 5, Dhanmondi, Dhaka", status: "Completed", paid: true,
  },
  {
    key: "h11", customer: "farhan", pkg: "Birthday Party Combo", eventType: "Birthday", guests: 35, day: -5, time: "18:00",
    location: "House 12, Road 5, Dhanmondi, Dhaka", status: "Completed",
  },
  {
    key: "h12", customer: "imran", pkg: "Rooftop BBQ Night", eventType: "Outdoor Event", guests: 60, day: 0, time: "19:30",
    location: "Rooftop, Plot 7, Block B, Bashundhara R/A, Dhaka", status: "In Progress",
  },
  {
    key: "h13", customer: "tanvir", pkg: "Office Lunch Box", eventType: "Corporate", guests: 40, day: 6, time: "13:00",
    location: "Level 9, Navana Tower, Gulshan Avenue, Dhaka", status: "Preparation",
  },
  {
    key: "h14", customer: "sadia", pkg: "Shahi Kacchi Wedding Feast", eventType: "Wedding", guests: 180, day: 20, time: "13:00",
    location: "Lakeshore Convention Hall, Gulshan 1, Dhaka", status: "Confirmed", note: "Serving line ready by 12:30.",
  },
  {
    key: "h15", customer: "rumana", pkg: "Conference Buffet", eventType: "Corporate", guests: 55, day: 25, time: "13:00",
    location: "Training Room, House 8, Road 13, Banani, Dhaka", status: "Pending",
  },
  {
    key: "h16", customer: "farhan", pkg: "Holud Night Curry Spread", eventType: "Wedding", guests: 110, day: 30, time: "20:00",
    location: "Community Center, Road 8, Dhanmondi, Dhaka", status: "Pending",
  },
  {
    key: "h17", customer: "imran", pkg: "Plated Reception Dinner", eventType: "Other", guests: 80, day: 18, time: "20:00",
    location: "Banquet Hall, Road 2, Gulshan 2, Dhaka", status: "Rejected", note: "We are fully booked on that date.",
  },
  {
    key: "h18", customer: "farhan", pkg: "Evening Snacks and Tea", eventType: "Other", guests: 30, day: 40, time: "17:00",
    location: "House 12, Road 5, Dhanmondi, Dhaka", status: "Cancelled", note: "Event moved to a later date.",
  },
]

const DAY = 24 * 60 * 60 * 1000
const PROGRESS = ["Pending", "Confirmed", "Preparation", "In Progress", "Completed"]
const STEP_FIELDS: Record<string, string> = {
  Confirmed: "confirmedAt",
  Preparation: "preparationStartedAt",
  "In Progress": "startedAt",
  Completed: "completedAt",
}

const at = (base: number, hours: number) => new Date(base + hours * 60 * 60 * 1000)
const ymd = (date: Date) => date.toISOString().slice(0, 10).replaceAll("-", "")

function timeline(seed: HistorySeed, eventDate: Date, customerId: ObjectId, managerId: ObjectId) {
  const event = eventDate.getTime()
  // Requests come in 2 to 3 weeks ahead, or 4 days ago for upcoming ones still pending.
  const createdAt = new Date(Math.min(event - 18 * DAY, Date.now() - 4 * DAY))
  const fields: Document = {}
  const steps: Document[] = [{ status: "Pending", at: createdAt, by: customerId }]

  if (seed.status === "Rejected") {
    fields.rejectedAt = at(createdAt.getTime(), 20)
    fields.rejectionReason = seed.note
    steps.push({ status: "Rejected", at: fields.rejectedAt, by: managerId, note: seed.note })
  } else if (seed.status === "Cancelled") {
    fields.cancelledAt = at(createdAt.getTime(), 30)
    fields.cancelReason = seed.note
    steps.push({ status: "Cancelled", at: fields.cancelledAt, by: customerId, note: seed.note })
  } else {
    const reached = PROGRESS.indexOf(seed.status)
    const stepTimes: Record<string, Date> = {
      Confirmed: at(createdAt.getTime(), 6),
      Preparation: new Date(Math.min(at(event, -30).getTime(), Date.now() - 2 * 60 * 60 * 1000)),
      "In Progress": new Date(Math.min(at(event, 10).getTime(), Date.now() - 60 * 60 * 1000)),
      Completed: at(event, 17),
    }
    for (const status of PROGRESS.slice(1, reached + 1)) {
      fields[STEP_FIELDS[status]!] = stepTimes[status]
      steps.push({ status, at: stepTimes[status], by: managerId, note: status === "Confirmed" ? seed.note ?? "" : "" })
    }
  }
  return { createdAt, fields, steps }
}

export async function seedHistory(db: Db, customers: Map<string, ObjectId>, fresh: boolean) {
  const bookings = db.collection("bookings")
  const payments = db.collection("payments")
  const reviews = db.collection("reviews")

  if (fresh) {
    const old = await bookings.find({ seedKey: { $exists: true } }, { projection: { _id: 1 } }).toArray()
    const ids = old.map((b) => b._id)
    await payments.deleteMany({ bookingId: { $in: ids } })
    await reviews.deleteMany({ bookingId: { $in: ids } })
    await bookings.deleteMany({ _id: { $in: ids } })
    console.log(`  history   removed ${ids.length} old demo bookings`)
  }

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const touched = new Set<string>()
  let added = 0

  for (const [index, seed] of history.entries()) {
    if (await bookings.findOne({ seedKey: seed.key }, { projection: { _id: 1 } })) continue

    const pkg = await db.collection("packages").findOne({ name: seed.pkg })
    if (!pkg) throw new Error(`Package "${seed.pkg}" is missing. Seed packages first.`)
    const manager = await db.collection("user").findOne({ _id: pkg.managerId })
    const category = await db.collection("categories").findOne({ _id: pkg.categoryId })
    const customerId = customers.get(seed.customer)!
    const customer = demoCustomers.find((c) => c.key === seed.customer)!

    const eventDate = new Date(today.getTime() + seed.day * DAY)
    const { createdAt, fields, steps } = timeline(seed, eventDate, customerId, pkg.managerId)
    const totalAmount = pkg.pricePerPerson * seed.guests
    const bookingId = new ObjectId()

    const booking: Document = {
      _id: bookingId,
      seedKey: seed.key,
      customerId,
      customerName: customer.name,
      customerEmail: customer.email,
      contactPhone: customer.phone,
      managerId: pkg.managerId,
      packageId: pkg._id,
      packageSnapshot: {
        name: pkg.name,
        image: pkg.image,
        categoryName: category?.name ?? "",
        businessName: manager?.businessName ?? manager?.name ?? "",
        pricePerPerson: pkg.pricePerPerson,
        minGuests: pkg.minGuests,
        menuItems: pkg.menuItems,
      },
      eventType: seed.eventType,
      eventDate,
      eventTime: seed.time,
      location: seed.location,
      guestCount: seed.guests,
      specialRequests: "",
      pricePerPerson: pkg.pricePerPerson,
      totalAmount,
      status: seed.status,
      paymentStatus: "Unpaid",
      statusHistory: steps,
      ...fields,
      createdAt,
      updatedAt: steps.at(-1)!.at,
    }

    if (seed.paid) {
      const paidAt = at(eventDate.getTime(), 30)
      const transactionId = `CTL-${ymd(paidAt)}-SEED${String(index + 1).padStart(4, "0")}`
      Object.assign(booking, { paymentStatus: "Paid", paidAt, transactionId, paidAmount: totalAmount, updatedAt: paidAt })
      await payments.insertOne({
        transactionId,
        bookingId,
        customerId,
        managerId: pkg.managerId,
        customerName: customer.name,
        customerEmail: customer.email,
        packageName: pkg.name,
        amount: totalAmount,
        currency: "BDT",
        method: "Card (VISA •••• 4242)",
        stripeSessionId: `cs_seed_${seed.key}`,
        stripePaymentIntentId: null,
        status: "Paid",
        paidAt,
        createdAt: paidAt,
        updatedAt: paidAt,
      })
    }
    await bookings.insertOne(booking)

    if (seed.review) {
      await reviews.insertOne({
        bookingId,
        packageId: pkg._id,
        managerId: pkg.managerId,
        customerId,
        customerName: customer.name,
        packageName: pkg.name,
        businessName: booking.packageSnapshot.businessName,
        eventType: seed.eventType,
        rating: seed.review.rating,
        comment: seed.review.comment,
        isVisible: true,
        createdAt: at(eventDate.getTime(), 54),
      })
    }
    touched.add(pkg._id.toHexString())
    added++
  }

  // seedPackages resets bookingCount to its base number, so demo bookings are added back on every run.
  const counts = await bookings
    .aggregate([{ $match: { seedKey: { $exists: true } } }, { $group: { _id: "$packageId", count: { $sum: 1 } } }])
    .toArray()
  for (const { _id, count } of counts) {
    await db.collection("packages").updateOne({ _id }, { $inc: { bookingCount: count } })
    touched.add(_id.toHexString())
  }
  for (const id of touched) await refreshPackageRating(new ObjectId(id))

  // Demo accounts "joined" a few weeks before their first booking, so the sign-up chart has history too.
  const firstBookings = await bookings
    .aggregate([
      { $match: { seedKey: { $exists: true } } },
      { $project: { users: ["$customerId", "$managerId"], createdAt: 1 } },
      { $unwind: "$users" },
      { $group: { _id: "$users", first: { $min: "$createdAt" } } },
    ])
    .toArray()
  for (const { _id, first } of firstBookings) {
    const joined = new Date(first.getTime() - (_id.equals(customers.get("farhan")) ? 12 : 25) * DAY)
    await db.collection("user").updateOne({ _id, createdAt: { $gt: joined } }, { $set: { createdAt: joined } })
  }

  console.log(`  history   ${added} demo bookings added, ${history.length - added} already there`)
}
