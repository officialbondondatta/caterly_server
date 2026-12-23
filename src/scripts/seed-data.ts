// Demo content for `npm run seed`. Photos are free Unsplash images, re-hosted on Cloudinary by the seed.

export const unsplash = (id: string) =>
  `https://images.unsplash.com/photo-${id}?w=1600&q=80&auto=format&fit=crop`

export const categorySeeds = [
  {
    name: "Wedding Catering",
    icon: "heart",
    description: "Full-service menus for receptions and holud nights, from welcome drinks to dessert tables.",
    photo: "1519225421980-715cb0215aed",
  },
  {
    name: "Corporate Catering",
    icon: "briefcase",
    description: "Lunch boxes, conference buffets and evening dinners for teams of 20 to 2,000.",
    photo: "1511578314322-379afb476865",
  },
  {
    name: "Birthday Party Catering",
    icon: "cake",
    description: "Party platters, kids' menus and cakes for birthdays at home or at a venue.",
    photo: "1530103862676-de8c9debad1d",
  },
  {
    name: "Outdoor Event Catering",
    icon: "trees",
    description: "BBQ, live stations and buffet setups for rooftops, gardens and open-air venues.",
    photo: "1517457373958-b7bdd4587205",
  },
  {
    name: "Family Gathering Catering",
    icon: "users",
    description: "Home-style dishes in shareable portions for Eid, milad, aqiqah and family dinners.",
    photo: "1528605248644-14dd04022da1",
  },
]

export const catererSeeds = [
  {
    key: "shorshe",
    name: "Nadia Rahman",
    email: "shorshe.kitchen@example.com",
    phone: "+880 1711 204455",
    businessName: "Shorshe Kitchen",
    businessDescription:
      "Bengali home-style catering run by Nadia Rahman since 2016. Known for mutton kacchi, roast polao and mustard fish. Cooks in Mohammadpur and serves events across Dhaka.",
    businessPhone: "+880 1711 204455",
    businessAddress: "Road 3, Block C, Mohammadpur, Dhaka 1207",
    photo: "1551218808-94e220e084d2",
  },
  {
    key: "tandoor",
    name: "Arif Hossain",
    email: "tandoor.table@example.com",
    phone: "+880 1819 553210",
    businessName: "Tandoor Table",
    businessDescription:
      "Grill, buffet and plated menus for offices, rooftops and receptions. Live tandoor and BBQ stations with our own crew and equipment. Based in Gulshan.",
    businessPhone: "+880 1819 553210",
    businessAddress: "House 21, Road 103, Gulshan 2, Dhaka 1212",
    photo: "1414235077428-338989a2e8c0",
  },
]

type MenuSeed = { name: string; description: string; category: string; photo?: string }

export const packageSeeds: {
  caterer: string
  category: string
  name: string
  description: string
  additionalInfo: string
  pricePerPerson: number
  minGuests: number
  isFeatured?: boolean
  bookingCount?: number
  photo: string
  menu: MenuSeed[]
}[] = [
  {
    caterer: "shorshe",
    category: "wedding-catering",
    name: "Shahi Kacchi Wedding Feast",
    description:
      "Mutton kacchi biryani cooked in sealed deg pots, with roast chicken, borhani and firni. The standard menu for a Dhaka wedding reception.",
    additionalInfo:
      "Includes serving staff (1 per 25 guests), chafing dishes and disposable plates. Ceramic plates cost extra. We need the venue kitchen or a covered area for 3 hours before serving.",
    pricePerPerson: 1200,
    minGuests: 150,
    isFeatured: true,
    bookingCount: 42,
    photo: "1589302168068-964664d93dc0",
    menu: [
      { name: "Mutton Kacchi Biryani", description: "Basmati rice and bone-in mutton slow-cooked with potato.", category: "Main Course" },
      { name: "Chicken Roast", description: "Quarter chicken in a mild, sweet onion gravy.", category: "Main Course" },
      { name: "Jali Kabab", description: "Spiced beef patties dipped in egg and shallow fried.", category: "Appetizer" },
      { name: "Green Salad", description: "Cucumber, tomato, onion and green chilli with lime.", category: "Side Dish", photo: "1540189549336-e6e99c3679fe" },
      { name: "Firni", description: "Ground rice pudding with cardamom, served chilled in clay bowls.", category: "Dessert" },
      { name: "Borhani", description: "Spiced yogurt drink with mint and black salt.", category: "Beverage" },
    ],
  },
  {
    caterer: "shorshe",
    category: "wedding-catering",
    name: "Holud Night Curry Spread",
    description:
      "A relaxed holud menu with plain polao and three curries, so guests can eat between dances. Mild enough for children and elders.",
    additionalInfo: "Served buffet style. Yellow and green table decor is available for 8,000 BDT extra.",
    pricePerPerson: 850,
    minGuests: 100,
    bookingCount: 18,
    photo: "1585937421612-70a008356fbe",
    menu: [
      { name: "Plain Polao", description: "Fragrant chinigura rice cooked in ghee.", category: "Main Course" },
      { name: "Chicken Rezala", description: "Chicken in a white yogurt and cashew gravy.", category: "Main Course" },
      { name: "Beef Bhuna", description: "Slow-cooked beef in a thick, dry masala.", category: "Main Course" },
      { name: "Mixed Vegetable", description: "Seasonal vegetables cooked with panch phoron.", category: "Side Dish" },
      { name: "Shahi Jilapi", description: "Large spiral jilapi soaked in syrup.", category: "Dessert" },
      { name: "Soft Drinks", description: "Assorted 250ml cans.", category: "Beverage" },
    ],
  },
  {
    caterer: "shorshe",
    category: "family-gathering-catering",
    name: "Eid Dawat Roast Polao",
    description:
      "Roast polao with chicken, beef rezala and shemai for Eid lunches and family dawats. Delivered hot in insulated boxes, ready to serve at home.",
    additionalInfo: "Delivery inside Dhaka city is free. Serving staff are optional (1,500 BDT per person per event).",
    pricePerPerson: 750,
    minGuests: 40,
    bookingCount: 27,
    photo: "1631515243349-e0cb75fb8d3a",
    menu: [
      { name: "Roast Polao", description: "Chinigura polao with a whole chicken leg roast on top.", category: "Main Course" },
      { name: "Beef Rezala", description: "Tender beef in a rich white gravy.", category: "Main Course" },
      { name: "Egg Curry", description: "Boiled eggs in an onion-tomato gravy.", category: "Side Dish" },
      { name: "Shemai", description: "Vermicelli cooked in milk with raisins and nuts.", category: "Dessert" },
      { name: "Panna Cotta Cups", description: "Vanilla panna cotta with strawberry, in small jars.", category: "Dessert", photo: "1488477181946-6428a0291777" },
    ],
  },
  {
    caterer: "shorshe",
    category: "family-gathering-catering",
    name: "Evening Snacks and Tea",
    description:
      "Samosa, chicken patties and tea for milads, small meetings and evening get-togethers. Light, quick and easy to serve.",
    additionalInfo: "Tea is served from urns with disposable cups. Add a sweet box for 60 BDT per guest.",
    pricePerPerson: 250,
    minGuests: 25,
    bookingCount: 35,
    photo: "1601050690597-df0568f70950",
    menu: [
      { name: "Vegetable Samosa", description: "Crisp pastry filled with spiced potato and peas.", category: "Appetizer", photo: "1601050690597-df0568f70950" },
      { name: "Chicken Patties", description: "Flaky pastry with minced chicken filling.", category: "Appetizer" },
      { name: "Chotpoti", description: "Chickpeas with egg, tamarind and onion.", category: "Side Dish" },
      { name: "Sandesh", description: "Fresh chhana sweet from a local mishti shop.", category: "Dessert" },
      { name: "Milk Tea", description: "Strong tea with milk and sugar on the side.", category: "Beverage" },
    ],
  },
  {
    caterer: "shorshe",
    category: "birthday-party-catering",
    name: "Birthday Party Combo",
    description:
      "Fried chicken, pasta, sandwiches and a two-pound cake. Built for children's birthdays at home or in a community hall.",
    additionalInfo: "Cake message and flavour can be chosen after booking. Balloons and decor are not included.",
    pricePerPerson: 550,
    minGuests: 30,
    isFeatured: true,
    bookingCount: 22,
    photo: "1600891964599-f61ba0e24092",
    menu: [
      { name: "Crispy Fried Chicken", description: "Two pieces per guest with fries.", category: "Main Course" },
      { name: "Chicken Pasta", description: "Penne in a creamy white sauce.", category: "Main Course" },
      { name: "Club Sandwich", description: "Chicken, egg and vegetables in toasted bread.", category: "Appetizer" },
      { name: "Strawberry Cream Cake", description: "Two-pound sponge cake with fresh cream and berries.", category: "Dessert", photo: "1565958011703-44f9829ba187" },
      { name: "Mango Juice", description: "Chilled 200ml packs.", category: "Beverage" },
    ],
  },
  {
    caterer: "tandoor",
    category: "corporate-catering",
    name: "Office Lunch Box",
    description:
      "Individually packed lunch boxes delivered to your office by 1pm. Rice or salad base with a choice of chicken or fish.",
    additionalInfo: "Order by 6pm the day before. Boxes are labelled by name if you send a guest list.",
    pricePerPerson: 380,
    minGuests: 30,
    bookingCount: 60,
    photo: "1546069901-ba9599a7e63c",
    menu: [
      { name: "Grilled Chicken Bowl", description: "Herb chicken on rice with roasted vegetables.", category: "Main Course" },
      { name: "Fish Fillet Bowl", description: "Pan-seared bhetki with lemon butter rice.", category: "Main Course" },
      { name: "Garden Salad", description: "Mixed greens, corn, egg and house dressing.", category: "Side Dish" },
      { name: "Brownie", description: "Chocolate brownie square.", category: "Dessert" },
      { name: "Mineral Water", description: "500ml bottle per box.", category: "Beverage" },
    ],
  },
  {
    caterer: "tandoor",
    category: "corporate-catering",
    name: "Conference Buffet",
    description:
      "A full-day buffet for seminars and annual meetings: morning snacks, a hot lunch and afternoon tea, set up and cleared by our staff.",
    additionalInfo: "Includes buffet counters, linen and two refills of tea and coffee. Projector or stage setup is not included.",
    pricePerPerson: 650,
    minGuests: 50,
    isFeatured: true,
    bookingCount: 31,
    photo: "1504674900247-0877df9cc836",
    menu: [
      { name: "Chicken Tikka", description: "Tandoor-grilled boneless chicken.", category: "Appetizer" },
      { name: "Vegetable Fried Rice", description: "Wok-fried rice with egg and vegetables.", category: "Main Course" },
      { name: "Thai Beef", description: "Stir-fried beef with chilli and basil.", category: "Main Course" },
      { name: "Caesar Salad", description: "Lettuce, croutons and parmesan dressing.", category: "Side Dish", photo: "1540189549336-e6e99c3679fe" },
      { name: "Fruit Custard", description: "Vanilla custard with seasonal fruit.", category: "Dessert" },
      { name: "Tea and Coffee", description: "Served at the morning and afternoon breaks.", category: "Beverage" },
    ],
  },
  {
    caterer: "tandoor",
    category: "outdoor-event-catering",
    name: "Rooftop BBQ Night",
    description:
      "Live charcoal grill with chicken, beef and fish skewers, naan from the tandoor, and our own grill crew. For rooftops, gardens and resort nights.",
    additionalInfo:
      "We bring grills, charcoal, gas burners and fire extinguishers. The venue must allow open flame. Minimum 2 hours of grill service.",
    pricePerPerson: 1100,
    minGuests: 60,
    isFeatured: true,
    bookingCount: 25,
    photo: "1555939594-58d7cb561ad1",
    menu: [
      { name: "Chicken Shashlik", description: "Chicken, capsicum and onion skewers.", category: "Main Course" },
      { name: "Beef Seekh Kabab", description: "Minced beef kababs grilled on skewers.", category: "Main Course" },
      { name: "Grilled Rupchanda", description: "Whole pomfret with lemon and chilli.", category: "Main Course" },
      { name: "Butter Naan", description: "Baked fresh in a clay tandoor.", category: "Side Dish" },
      { name: "Mint Chutney and Salad", description: "Yogurt mint sauce with onion salad.", category: "Side Dish" },
      { name: "Lemon Mint Soda", description: "Fresh lime soda with mint.", category: "Beverage" },
    ],
  },
  {
    caterer: "tandoor",
    category: "wedding-catering",
    name: "Plated Reception Dinner",
    description:
      "A seated three-course dinner for smaller receptions and engagement parties. Each table gets its own server.",
    additionalInfo: "Ceramic plates, glassware and table linen included. One server per two tables.",
    pricePerPerson: 1800,
    minGuests: 80,
    bookingCount: 9,
    photo: "1467003909585-2f8a72700288",
    menu: [
      { name: "Prawn Tempura", description: "Lightly battered prawns with sweet chilli dip.", category: "Appetizer" },
      { name: "Pan-Seared Salmon", description: "Salmon fillet with a mango salsa and greens.", category: "Main Course" },
      { name: "Chicken Steak", description: "Grilled chicken breast with pepper sauce.", category: "Main Course" },
      { name: "Sauteed Vegetables", description: "Butter-tossed seasonal vegetables.", category: "Side Dish" },
      { name: "Berry Layer Cake", description: "Slice of sponge cake with cream and raspberries.", category: "Dessert", photo: "1565958011703-44f9829ba187" },
      { name: "Fresh Juice", description: "Orange or watermelon, by season.", category: "Beverage" },
    ],
  },
]
