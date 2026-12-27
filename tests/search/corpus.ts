/**
 * Made-up notes for judging search, shaped like Keelan's: short notes from
 * podcasts, videos, articles and books. Several are near misses on purpose
 * (building a team, muscle cars, mussels) so that loose matching shows up.
 */
export type SampleNote = {
  title: string;
  text: string;
  folder?: string;
  tags?: string[];
  source?: {
    title?: string;
    url: string;
    show?: string;
    episode?: string;
    guests?: string[];
    type?: "podcast" | "video" | "article" | "book" | "other";
  };
};

export const NOTES = {
  // Training
  hypertrophy: {
    title: "Hypertrophy basics",
    text: "Train each muscle twice a week.\nAim for 10 to 20 hard sets per muscle group.\nStop one or two reps short of failure on big lifts.\nEat 1.6 g of protein per kg of bodyweight.",
    folder: "Training",
    tags: ["fitness"],
    source: {
      title: "Dr Andy Galpin: How to Build Strength & Muscle | Huberman Lab",
      url: "https://www.youtube.com/watch?v=IAnhFUUCq6c",
    },
  },
  overload: {
    title: "Gym notes",
    text: "Progressive overload is what builds size: add weight or reps every week.\nRest 2 to 3 minutes between sets for the heavy compound lifts.\nFull range of motion beats partials for most people.",
    folder: "Training",
    tags: ["strength training"],
    source: {
      title: "Mike Israetel interview",
      url: "https://www.youtube.com/watch?v=rpisraetel1",
      show: "Modern Wisdom",
      episode: "The Science of Lifting for Growth",
      guests: ["Dr Mike Israetel"],
      type: "podcast",
    },
  },
  proteinTiming: {
    title: "Protein timing",
    text: "Total daily protein matters more than when you eat it.\nLeucine triggers muscle protein synthesis.\nSpread intake over 3 or 4 meals if it is easy, but do not stress about the anabolic window.",
    folder: "Nutrition",
    tags: ["nutrition"],
    source: {
      title: "#1 Layne Norton",
      url: "https://open.spotify.com/episode/4layne",
    },
  },
  creatine: {
    title: "Creatine",
    text: "5 g daily, no loading phase needed.\nHelps you gain lean mass and power output.\nSome early water weight is normal.",
    folder: "Nutrition",
    tags: ["supplements"],
    source: { title: "Examine", url: "https://examine.com/supplements/creatine", type: "article" },
  },
  zone2: {
    title: "Zone 2",
    text: "Easy steady cardio where you can still hold a conversation.\n3 to 4 hours a week builds mitochondria and fat burning.\nMost amateurs do their easy days too hard.",
    folder: "Training",
    tags: ["endurance"],
    source: {
      title: "Training for longevity",
      url: "https://peterattiamd.com/inigo",
      show: "The Peter Attia Drive",
      episode: "#201 Deep dive back into Zone 2",
      guests: ["Iñigo San-Millán"],
      type: "podcast",
    },
  },
  marathon: {
    title: "Dublin Marathon plan",
    text: "16 weeks, four runs a week.\nLong run on Sunday, building to 32 km.\nTaper for the last two weeks.\nPractise gels on the long runs.",
    folder: "Training",
    tags: ["running"],
  },
  knee: {
    title: "Runner's knee",
    text: "Pain around the kneecap usually comes from doing too much too soon.\nStrengthen the hips and quads, shorten the stride, and cut mileage by half for two weeks.",
    folder: "Training",
    tags: ["injury"],
    source: { title: "Physio appointment", url: "https://example.com/physio" },
  },
  cycling: {
    title: "FTP test",
    text: "20 minutes all out on the bike, then take 95 percent of average watts.\nRetest every 6 weeks.\nSweet spot intervals gave the biggest jump last spring.",
    folder: "Training",
    tags: ["cycling"],
  },
  mobility: {
    title: "Hip mobility routine",
    text: "Couch stretch, 90/90 switches and deep squat holds.\nTen minutes each morning.\nLoosens tight hip flexors from sitting all day.",
    folder: "Training",
  },

  // Health
  sleep: {
    title: "Better nights",
    text: "Keep the bedroom around 18 degrees and dark.\nSame wake time every day, even on weekends.\nShort nights lower testosterone and slow recovery.\nAlcohol wrecks REM.",
    folder: "Health",
    tags: ["health"],
    source: {
      title: "Matt Walker on Diary of a CEO",
      url: "https://www.youtube.com/watch?v=mwalker",
      show: "The Diary Of A CEO",
      guests: ["Matthew Walker"],
      type: "podcast",
    },
  },
  caffeine: {
    title: "Caffeine cut-off",
    text: "Half of a midday coffee is still in your system at 6 pm.\nWait 90 minutes after waking for the first cup.\nNone after 1 pm if you want deep sleep.",
    folder: "Health",
    source: {
      title: "Using Caffeine to Optimize Mental & Physical Performance",
      url: "https://www.hubermanlab.com/episode/caffeine",
      show: "Huberman Lab",
      guests: [],
      type: "podcast",
    },
  },
  cold: {
    title: "Ice baths",
    text: "11 minutes a week in total is enough.\nRaises dopamine for hours.\nNot straight after lifting, since it blunts growth.",
    folder: "Health",
    source: {
      title: "Dr Susanna Søberg: Cold and Heat Exposure | Huberman Lab",
      url: "https://www.youtube.com/watch?v=soberg",
    },
  },
  glucose: {
    title: "Blood sugar spikes",
    text: "Eat vegetables first, then protein, then carbs.\nA ten minute walk after dinner flattens the curve.\nVinegar before a meal helps a little.",
    folder: "Nutrition",
    source: {
      title: "Glucose Revolution",
      url: "https://example.com/glucose-revolution",
      guests: ["Jessie Inchauspé"],
      type: "book",
    },
  },
  gut: {
    title: "Microbiome",
    text: "30 different plants a week.\nFermented foods like kefir and kimchi raise diversity more than fibre alone.\nUltra-processed food does the opposite.",
    folder: "Nutrition",
    source: {
      title: "Tim Spector on gut health",
      url: "https://zoe.com/podcast/spector",
      show: "ZOE Science & Nutrition",
      guests: ["Tim Spector"],
      type: "podcast",
    },
  },
  anxiety: {
    title: "Physiological sigh",
    text: "Two inhales through the nose, one long exhale through the mouth.\nFastest way to calm down in the moment.\nFive minutes a day lowers stress over a month.",
    folder: "Health",
    source: {
      title: "Tools for Managing Stress & Anxiety",
      url: "https://www.hubermanlab.com/episode/stress",
      show: "Huberman Lab",
      type: "podcast",
    },
  },
  meditation: {
    title: "Waking Up course",
    text: "Notice the thought, then notice who is noticing.\nTen minutes daily beats an hour on Sunday.\nThe point is not to feel relaxed, it is to see clearly.",
    folder: "Health",
    tags: ["mindfulness"],
    source: { title: "Sam Harris introduction", url: "https://wakingup.com" },
  },
  adhd: {
    title: "Attention and focus",
    text: "Work in 90 minute blocks with the phone in another room.\nVisual focus drives mental focus: stare at one point for 30 seconds before starting.\nWhite noise helps some people concentrate.",
    folder: "Productivity",
    source: {
      title: "Focus Toolkit",
      url: "https://www.hubermanlab.com/episode/focus",
      show: "Huberman Lab",
      type: "podcast",
    },
  },

  // Work and business
  team: {
    title: "Company building",
    text: "Building a team: hire slowly and fire fast.\nBuilding culture takes years.\nFounders should interview the first 50 people themselves.",
    folder: "Business",
    tags: ["business"],
    source: {
      title: "How I Built This: Airbnb",
      url: "https://example.com/hibt-airbnb",
      show: "How I Built This",
      guests: ["Joe Gebbia"],
      type: "podcast",
    },
  },
  pricing: {
    title: "Grand Slam offers",
    text: "Charge more by raising perceived likelihood of success and cutting effort for the customer.\nStack bonuses instead of discounting.\nGuarantees remove risk.",
    folder: "Business",
    tags: ["sales"],
    source: {
      title: "$100M Offers",
      url: "https://example.com/100m-offers",
      guests: ["Alex Hormozi"],
      type: "book",
    },
  },
  fundraising: {
    title: "Raising a seed round",
    text: "Talk to 50 investors in two weeks so that offers land together.\nLead with traction, not the deck.\nSAFE with a cap is the usual structure.",
    folder: "Business",
    tags: ["startups"],
    source: { title: "Y Combinator: How to raise money", url: "https://www.ycombinator.com/library/raise" },
  },
  negotiation: {
    title: "Never split the difference",
    text: "Mirror the last three words.\nLabel the emotion: it sounds like you are worried about timing.\nAsk calibrated how and what questions.\nA no is the start of the conversation.",
    folder: "Business",
    source: {
      title: "Never Split the Difference",
      url: "https://example.com/nstd",
      guests: ["Chris Voss"],
      type: "book",
    },
  },
  storytelling: {
    title: "Pitching with stories",
    text: "Start in the middle of the action.\nOne person, one problem, one change.\nCut every detail that does not move the plot.",
    folder: "Business",
    source: { title: "Matthew Dicks, Storyworthy", url: "https://example.com/storyworthy", type: "book" },
  },
  investing: {
    title: "Index funds",
    text: "Buy a global tracker every month and leave it alone.\nFees compound just like returns.\nTime in the market beats timing the market.",
    folder: "Money",
    tags: ["finance"],
    source: {
      title: "Morgan Housel: The Psychology of Money",
      url: "https://example.com/housel",
      show: "The Tim Ferriss Show",
      guests: ["Morgan Housel"],
      type: "podcast",
    },
  },
  mortgage: {
    title: "House deposit",
    text: "First-time buyers need 10 percent down.\nHelp to Buy gives back up to 30,000 euro on a new build.\nFix the rate for at least 3 years.",
    folder: "Money",
    source: { title: "Citizens Information", url: "https://www.citizensinformation.ie/en/housing" },
  },
  pension: {
    title: "Pension",
    text: "Max out the employer match first.\nTax relief at 40 percent on contributions.\nCan be drawn from age 60.",
    folder: "Money",
  },
  habits: {
    title: "Atomic habits",
    text: "Make it obvious, attractive, easy and satisfying.\nStack a new habit on an old one.\nNever miss twice.\nYou fall to the level of your systems.",
    folder: "Productivity",
    tags: ["habits"],
    source: { title: "Atomic Habits by James Clear", url: "https://jamesclear.com/atomic-habits", type: "book" },
  },
  procrastination: {
    title: "Why we put things off",
    text: "Avoiding a task is about avoiding a feeling, not laziness.\nShrink the first step until it is silly.\nForgive yourself for yesterday.",
    folder: "Productivity",
    source: { title: "Tim Urban TED talk", url: "https://www.ted.com/talks/tim_urban", type: "video" },
  },
  deepwork: {
    title: "Deep work",
    text: "Schedule every minute of the day.\nQuit social media for 30 days and see what you miss.\nShallow tasks go in one batch after 4 pm.",
    folder: "Productivity",
    source: {
      title: "Cal Newport on Lex Fridman",
      url: "https://www.youtube.com/watch?v=newport",
      show: "Lex Fridman Podcast",
      episode: "#166 Deep Work, Focus, Productivity, Email, and Social Media",
      guests: ["Cal Newport"],
      type: "podcast",
    },
  },

  // Technology and science
  llm: {
    title: "How language models work",
    text: "Predict the next token, over and over.\nPre-training gives knowledge, fine-tuning gives manners.\nHallucination is the model doing its job without grounding.",
    folder: "Tech",
    tags: ["AI"],
    source: {
      title: "Andrej Karpathy: Intro to Large Language Models",
      url: "https://www.youtube.com/watch?v=zjkBMFhNj_g",
      type: "video",
    },
  },
  agi: {
    title: "Superintelligence worries",
    text: "The control problem: a system smarter than us may not share our goals.\nRacing between labs makes safety harder.\nHe thinks regulation will come only after a scare.",
    folder: "Tech",
    source: {
      title: "Geoffrey Hinton on the risks",
      url: "https://example.com/hinton",
      show: "The Diary Of A CEO",
      guests: ["Geoffrey Hinton"],
      type: "podcast",
    },
  },
  postgres: {
    title: "Database indexes",
    text: "B-tree for equality and ranges, GIN for arrays and full text.\nRun explain analyze before adding one.\nEvery index slows down writes.",
    folder: "Tech",
    tags: ["programming"],
  },
  react: {
    title: "React hooks gotchas",
    text: "Effects run after paint.\nStale closures come from missing dependencies.\nMost state you think you need can be derived.",
    folder: "Tech",
    tags: ["programming"],
  },
  blackholes: {
    title: "Black holes",
    text: "Time slows near the event horizon.\nHawking radiation means they evaporate, very slowly.\nThe one in our galaxy is called Sagittarius A*.",
    folder: "Science",
    source: {
      title: "Brian Cox on Joe Rogan",
      url: "https://open.spotify.com/episode/cox",
      show: "The Joe Rogan Experience",
      episode: "#1233 Brian Cox",
      guests: ["Brian Cox"],
      type: "podcast",
    },
  },
  climate: {
    title: "Heat pumps",
    text: "Move heat instead of making it, so one unit of power gives three of warmth.\nWork fine in Norway.\nInsulate the attic first.",
    folder: "Science",
    source: { title: "Volts", url: "https://www.volts.wtf/heat-pumps", show: "Volts", guests: ["David Roberts"], type: "podcast" },
  },

  // Life
  carbonara: {
    title: "Carbonara",
    text: "Guanciale, egg yolks, pecorino, black pepper.\nNo cream.\nTake the pan off the heat before the eggs go in.",
    folder: "Recipes",
    tags: ["cooking"],
  },
  mussels: {
    title: "Mussels in white wine",
    text: "Scrub and debeard them, throw out any that stay open.\nGarlic, shallots, half a bottle of white, lid on for 4 minutes.",
    folder: "Recipes",
    tags: ["cooking"],
  },
  bread: {
    title: "Sourdough",
    text: "Feed the starter twice the day before.\n75 percent hydration, four folds, overnight in the fridge.\nBake at 250 with the lid on for 20 minutes.",
    folder: "Recipes",
    tags: ["cooking"],
  },
  car: {
    title: "Ford Mustang",
    text: "The classic American muscle car.\nThe 1967 fastback is the one from Bullitt.\nParts are easy to find, rust is the problem.",
    folder: "Hobbies",
    source: { title: "Doug DeMuro review", url: "https://www.youtube.com/watch?v=mustang", type: "video" },
  },
  japan: {
    title: "Japan trip",
    text: "Tokyo 4 nights, Kyoto 3, Naoshima 1.\nGet a Suica card on the phone.\nBook the shinkansen seats with luggage space.",
    folder: "Travel",
    tags: ["travel"],
  },
  lisbon: {
    title: "Long weekend in Lisbon",
    text: "Stay in Graça, not Baixa.\nTram 28 early or not at all.\nPastéis at Manteigaria.",
    folder: "Travel",
    tags: ["travel"],
  },
  guitar: {
    title: "Fingerpicking practice",
    text: "Thumb keeps the bass going on beats one and three.\nSlow metronome, 60 bpm.\nBlackbird is a good first piece.",
    folder: "Hobbies",
  },
  stoicism: {
    title: "Marcus Aurelius",
    text: "You have power over your mind, not outside events.\nThe obstacle becomes the way.\nRehearse the worst so it loses its sting.",
    folder: "Philosophy",
    source: {
      title: "Ryan Holiday: Stoicism for modern life",
      url: "https://example.com/holiday",
      show: "The Daily Stoic",
      guests: ["Ryan Holiday"],
      type: "podcast",
    },
  },
  relationships: {
    title: "Four horsemen",
    text: "Criticism, contempt, defensiveness and stonewalling predict divorce.\nFive good moments for every bad one.\nTurn towards small bids for attention.",
    folder: "Relationships",
    source: { title: "John Gottman lecture", url: "https://example.com/gottman", type: "video" },
  },
  parenting: {
    title: "Good Inside",
    text: "Two things are true: you are a good kid having a hard time.\nHold the boundary and name the feeling.\nRepair matters more than getting it right.",
    folder: "Relationships",
    source: { title: "Dr Becky Kennedy on Armchair Expert", url: "https://example.com/becky", guests: ["Becky Kennedy"], show: "Armchair Expert", type: "podcast" },
  },
  rome: {
    title: "Fall of the Roman Republic",
    text: "Caesar crossed the Rubicon in 49 BC.\nThe Gracchi showed that violence worked in politics.\nVeterans were loyal to generals, not the state.",
    folder: "History",
    source: { title: "Death Throes of the Republic", url: "https://example.com/hh", show: "Hardcore History", guests: ["Dan Carlin"], type: "podcast" },
  },
  famine: {
    title: "The Great Famine",
    text: "Blight hit the potato crop in 1845.\nA million died and a million left.\nFood was still exported from Irish ports.",
    folder: "History",
    source: { title: "The Irish History Podcast", url: "https://example.com/ihp", show: "The Irish History Podcast", guests: ["Fin Dwyer"], type: "podcast" },
  },

  // A long note, shaped like the podcast agent's output.
  longevity: {
    title: "Outlive: living longer and better",
    text: [
      "Main idea",
      "Medicine treats disease too late. Aim to be strong and sharp at 90, not just alive.",
      "Exercise (12:40)",
      "- VO2 max is the strongest predictor of how long you live. Going from the bottom quarter to average halves the risk of dying early.",
      "- Grip strength and leg strength predict independence in old age.",
      "- One hard interval session a week: 4 minutes on, 4 minutes easy, repeated 4 times.",
      "Heart disease (48:15)",
      "- ApoB is a better marker than LDL cholesterol. Get it tested in your thirties.",
      "- Statins are cheap and well studied; discuss them early if there is a family history.",
      "Emotional health (1:31:00)",
      "- He spent years ignoring this and nearly lost his marriage.",
      "- Therapy helped more than any blood test.",
      "Cancer (1:52:30)",
      "- Early screening matters most. Consider a colonoscopy at 40 rather than 50.",
    ].join("\n"),
    folder: "Health",
    tags: ["longevity"],
    source: {
      title: "Peter Attia: Outlive",
      url: "https://www.youtube.com/watch?v=attia-outlive",
      show: "The Tim Ferriss Show",
      episode: "#661 Dr. Peter Attia on Longevity",
      guests: ["Peter Attia"],
      type: "podcast",
    },
  },
  // Long notes with many short lines, like the real ones.
  thinking: {
    title: "Thinking, Fast and Slow",
    text: [
      "Two systems", "System 1 is fast, automatic and emotional.", "System 2 is slow, effortful and lazy.",
      "We think we are using the second one far more than we are.",
      "Anchoring", "The first number you hear drags every later guess towards it.",
      "Works even when the number is clearly random, like a spinning wheel.",
      "Availability", "We judge how common something is by how easily examples come to mind.",
      "Plane crashes feel common because they make the news.",
      "Loss aversion", "Losing 100 hurts about twice as much as winning 100 feels good.",
      "People take silly risks to avoid locking in a loss.",
      "Regression to the mean", "A great performance is usually followed by a more ordinary one.",
      "Flight instructors thought that shouting worked. It was just chance evening out.",
      "Planning fallacy", "We plan for the best case. Ask how long similar projects took other people instead.",
      "Peak-end rule", "We remember the most intense moment and the last one, not the average.",
      "What you see is all there is", "The mind builds a confident story from whatever facts are in front of it and never asks what is missing.",
      "Halo effect", "One good quality makes us assume the others.",
      "My takeaways", "Write the prediction down before finding out the answer.",
      "Get independent opinions before a group talks.", "Use checklists for anything that repeats.",
    ].join("\n"),
    folder: "Psychology",
    source: { title: "Daniel Kahneman", url: "https://example.com/tfs", guests: ["Daniel Kahneman"], type: "book" },
  },
  lean: {
    title: "The Lean Startup",
    text: [
      "Build, measure, learn", "The aim is to get through the loop as quickly as possible.",
      "Everything a new company does is an experiment.",
      "Minimum viable product", "The smallest thing that lets you learn from real customers.",
      "Dropbox started with a three minute video, not software.",
      "Zappos took photos in shops and bought the shoes itself when orders came in.",
      "Vanity metrics", "Total sign-ups always go up, so they tell you nothing.",
      "Look at cohorts: did the people who joined this month behave better than last month's?",
      "Pivot or persevere", "Set the meeting in advance so it is not a crisis.",
      "Types of pivot: zoom in on one feature, change the customer, change the channel.",
      "Five whys", "Ask why five times to get from the symptom to the cause.",
      "Fix each level in proportion to how much it hurt.",
      "Small batches", "Problems show up sooner and less work is wasted.",
      "Innovation accounting", "First set the baseline, then tune the engine, then decide.",
      "Engines of growth", "Sticky: keep people from leaving.", "Viral: each user brings in more than one other.",
      "Paid: lifetime value above the cost of getting a customer.",
    ].join("\n"),
    folder: "Business",
    tags: ["startups"],
    source: { title: "Eric Ries", url: "https://example.com/lean", guests: ["Eric Ries"], type: "book" },
  },
  biology: {
    title: "Cell biology lecture 4",
    text: [
      "Membranes", "Phospholipid bilayer, heads out and tails in.", "Small uncharged molecules pass through freely.",
      "Ions need channels or pumps.", "Sodium potassium pump: 3 sodium out, 2 potassium in, costs one ATP.",
      "Organelles", "Nucleus holds the DNA.", "Ribosomes read RNA and make proteins.",
      "Golgi packs and labels them for delivery.", "Lysosomes break down waste.",
      "Respiration", "Glycolysis happens in the cytoplasm and nets 2 ATP.",
      "The Krebs cycle runs in the matrix.", "The electron transport chain makes most of the ATP and needs oxygen.",
      "Without oxygen, pyruvate becomes lactate.",
      "Cell division", "Prophase, metaphase, anaphase, telophase.",
      "Checkpoints stop damaged cells from dividing. Tumours are what you get when they fail.",
      "For the exam", "Draw the pump.", "Learn the numbers for each stage of respiration.",
      "Compare mitosis with meiosis in a table.",
    ].join("\n"),
    folder: "College",
    tags: ["biology"],
  },
  journal: {
    title: "Things to remember from 2025",
    text: [
      "January", "Said yes to too many projects and finished none of them.",
      "Dad's birthday dinner was the best night of the month.",
      "March", "Moved flat. Never carry a sofa up four floors again.",
      "The new place gets sun until eight.",
      "May", "Started leaving the phone in the kitchen at night. Read six books because of it.",
      "Swam in the sea at Howth for the first time in years.",
      "July", "Work was quiet. Learned to juggle.", "Festival in Galway with the lads. Rained the whole time, still great.",
      "September", "Asked for a raise and got it. Should have asked a year ago.",
      "Bought a decent chair for the desk and the back pain went away.",
      "November", "Said sorry to Mark. Took five minutes and I had put it off for months.",
      "For next year", "Fewer things, finished.", "Ring people instead of texting them.",
      "Book the summer trip before March.",
    ].join("\n"),
    folder: "Personal",
  },
  musk: {
    title: "Elon Musk biography",
    text: [
      "Childhood in Pretoria", "Beaten up at school, read the encyclopaedia for fun.",
      "Zip2 and PayPal", "Slept in the office and showered at the YMCA.", "Pushed out as chief executive while on honeymoon.",
      "SpaceX", "First three rocket launches failed. The fourth had to work, there was no money for a fifth.",
      "Question every requirement, and get the name of the person who made it.",
      "Delete parts first, then simplify, then speed up, and only then automate.",
      "Tesla", "The Model 3 ramp nearly killed the company.", "He slept on the factory floor.",
      "Took out robots that were slower than people.",
      "Management style", "Sets impossible deadlines and is late, but earlier than anyone else would be.",
      "Fires people on the spot.", "Demon mode, as his ex calls it.",
      "Twitter", "Cut three quarters of the staff in months.", "Bought it at the top of the market and tried to back out.",
      "What to copy", "Go to where the problem is.", "Know the cost of the raw materials.",
      "What not to copy", "Nearly everything about how he treats people.",
    ].join("\n"),
    folder: "Books",
    source: { title: "Walter Isaacson", url: "https://example.com/musk", guests: ["Walter Isaacson"], type: "book" },
  },
  // No source and no tags: the only context is what was typed.
  dopamine: {
    title: "Huberman on dopamine",
    text: "Chasing a reward every time makes the next one feel smaller.\nMix it up: train without music some days.\nScrolling first thing sets a bad baseline for the whole morning.",
    folder: "Health",
  },
  sauna: {
    title: "Heat exposure",
    text: "Rhonda Patrick says 20 minutes at 80 degrees, four times a week.\nLinked to a much lower chance of dying from heart problems.\nDrink plenty after.",
    folder: "Health",
  },
  bees: {
    title: "",
    text: "Bees do a waggle dance to tell the others where the flowers are. Angle is direction, length is distance.",
  },
  // Added with the second and third rounds of searches.
  testosterone: {title:"Hormones and lifting",text:"Heavy squats and enough sleep do more than any supplement.\nZinc only helps if you are low.\nBody fat above 25 percent drags levels down.",folder:"Health",source:{title:"Dr Kyle Gillett",url:"https://example.com/gillett",show:"Huberman Lab",guests:["Kyle Gillett"],type:"podcast"}},
  fasting: {title:"Time restricted eating",text:"Keep food inside an 8 hour window.\nMost of the benefit is simply eating less.\nSkipping breakfast is fine if training is later.",folder:"Nutrition"},
  wine: {title:"Wine tasting basics",text:"Look, swirl, smell, sip.\nTannin dries the mouth, acid makes it water.\nServe reds a little cooler than you think.",folder:"Hobbies"},
  ww1: {title:"Trench warfare",text:"The Somme cost 57,000 British casualties on the first day.\nMachine guns and barbed wire favoured the defender.\nTanks arrived in 1916 and broke down constantly.",folder:"History"},
  typing: {title:"TypeScript generics",text:"Constrain with extends.\nInfer the return type when you can.\nAvoid any, prefer unknown.",folder:"Tech"},
  dog: {title:"New puppy",text:"Crate training: short sessions with the door open.\nSocialise before 16 weeks.\nChew toys save the furniture.",folder:"Personal"},
  speech: {title:"Best man speech",text:"Three minutes, two jokes, one toast.\nTell the story about the canoe.\nDo not mention the ex.",folder:"Personal"},
  skin: {title:"Skincare",text:"Retinol at night, SPF 50 in the morning.\nVitamin C before sunscreen.\nMost creams do the same thing.",folder:"Health"},
  naval: {title:"Naval on wealth",text:"Seek wealth, not money or status.\nEarn with your mind, not your time.\nCode and media are leverage that works while you sleep.",folder:"Money",source:{title:"Naval Ravikant - The Angel Philosopher",url:"https://open.spotify.com/episode/naval",show:"The Knowledge Project",guests:["Naval Ravikant"],type:"podcast"}},
  garden: {title:"Vegetable patch",text:"Plant garlic before Christmas.\nSlugs hate copper tape.\nRotate the beds every year so the soil recovers.",folder:"Hobbies"},
  burnout: {title:"Burnout signs",text:"Tired even after a weekend off.\nCynical about things you used to enjoy.\nRest is not a reward for finishing.",folder:"Health",source:{title:"Mel Robbins",url:"https://example.com/mel",show:"The Mel Robbins Podcast",guests:["Mel Robbins"],type:"podcast"}},
  swim: {title:"Front crawl technique",text:"Roll the hips and keep the head still.\nHigh elbow on the catch.\nBreathe every third stroke.",folder:"Training"},
  blank: { title: "", text: "" },
} satisfies Record<string, SampleNote>;

export type NoteKey = keyof typeof NOTES;
