/**
 * Short searches that the model reads poorly, with a few words that say what
 * is meant. Each line is "words to spot: what they are about", and the first
 * line that fits is used. Write what the subject is about in general, not what
 * one note says. A list of related words made from word statistics was tried
 * instead and made results worse.
 */
const SUBJECTS = `
leg day, legs workout, squat, squats, deadlift, deadlifts, lunges: strength training for the leg muscles in the gym
arm day, biceps, triceps, bench press, chest day, abs, core strength: strength training to build muscle in the gym
warm up, warming up, cool down: preparing the body before exercise
overtraining, overreaching, deload: too much training and not enough recovery
soreness, doms: sore muscles after training and recovery
running economy, cadence, stride: running technique and efficiency
intervals, hiit, sprints, sprinting: short hard efforts with rest between them
lactate, threshold, ftp: endurance training intensity and lactate threshold
vo2 max, aerobic fitness: heart and lung fitness for endurance
tapering, taper, race day, racing: preparing for a race
triathlon, ironman: swimming, cycling and running endurance races
injury, injuries, injured, rehab: pain from sport, treatment and coming back to training
sore back, back pain, bad back, posture: pain in the back and spine, sitting and desk work
heart attack, heart disease, stroke: heart health, cholesterol, blood pressure and risk of dying
weight loss, lose weight, losing weight, fat loss, get lean, cutting: eating less, dieting, calories and body fat
bulking, gain weight, mass gain: eating more to build muscle and size
carbs, carb loading, fuelling, fueling: carbohydrates and eating for energy
hydration, electrolytes, dehydration: drinking enough water and salt
hangover, booze, drunk, sober: drinking alcohol and its effects
hunger, cravings, appetite: feeling hungry and wanting to eat
tiredness, tired, fatigue, exhausted, exhaustion, low energy: being tired, poor sleep, burnout and recovery
immune system, getting sick, colds, flu: illness, infection and staying healthy
aging, ageing, getting old, live longer, lifespan: ageing well and living a long healthy life
mental health, depression, depressed, sadness: low mood, therapy and emotional health
panic, panic attack, nervous, nerves, calm down: anxiety, stress and ways to feel calm
anger, temper, frustration: strong emotions and staying calm
willpower, self control, self discipline, discipline, motivation, consistency: building good habits, sticking to them and self-control
laziness, lazy, putting things off: procrastination and avoiding tasks
distraction, distractions, distracted, screen time: phones, social media and losing focus
time management, prioritising, prioritizing, busy, too busy: planning the day and choosing what to work on
confidence, self confidence, self esteem, imposter syndrome: believing in yourself
decision making, decisions, making decisions: how people judge and choose, and thinking errors
memory, remembering, studying, revision, exams: learning, studying and remembering things
creativity, creative, inspiration: having new ideas and making things
gratitude, happiness, joy, meaning of life: what makes life good
grief, funeral, losing someone: death of someone close and mourning
death, dying, mortality: people dying, killed or dead
loneliness, lonely, friendship, friends: friends, company and feeling alone
dating, romance, love: romantic relationships
wedding, weddings, bride, groom, best man: getting married, the wedding party, speech and toast
breakup, break up, divorce, arguments, arguing, fights: conflict between couples and relationships ending
tantrum, tantrums, toddler, baby, babies, newborn: raising young children, crying and parents
teenagers, school, homework: children, parents and education
pay rise, raise, promotion, salary, wages: asking for more pay at work
negotiation, negotiating, negotiate, haggling, persuasion, persuade, convince: bargaining, influencing people and getting to yes
public speaking, presentation, presentations, giving a talk: speaking to an audience
difficult conversations, feedback, giving feedback: talking honestly with someone about a problem
layoffs, redundancy, fired, getting fired, sacked: cutting staff and firing people from a company
recruitment, recruiting, interviewing: hiring people for a team
quitting my job, career change, new job, career: work, jobs and career choices
leadership, managing people, management, manager: leading a team and company culture
marketing, advertising, branding: getting customers and selling a product
side hustle, freelancing, passive income: making money outside a job
shares, stocks, etf, etfs, dividends: investing money in the stock market
interest rates, mortgage, first home: borrowing money to buy a house
inflation, recession, economy: prices, jobs and the state of the economy
taxes, tax return: paying income tax
budgeting, budget, saving money, debt: spending less and saving money
chat gpt, chatgpt, gpt, openai, claude, chatbot, chatbots, neural networks, deep learning: artificial intelligence and large language models
robots, automation, robotics: machines doing human work, artificial intelligence
javascript, typescript, python, coding, software: computer programming
rockets, mars, nasa: space travel and spacecraft
stars, planets, universe, galaxy, galaxies: astronomy, space, stars and black holes
quantum physics, quantum mechanics, relativity: physics of space, time and particles
evolution, genes, genetics, dna: biology, cells and how living things change
climate change, global warming, emissions: energy, heat and the environment
electric cars, evs, tesla: electric vehicles
world war, ww1, ww2, soldiers, battle, battles: soldiers fighting in a war
emperor, empire, romans, greeks: ancient history and rulers
religion, god, faith, spirituality: belief and prayer
politics, election, elections, government: voting, parties and power
flights, airport, airports, packing, itinerary: planning a trip abroad
hotels, places to stay, places to visit, city break: travel, sights and where to stay
fish, seafood, shellfish: cooking fish and shellfish
dessert, desserts, cake, cakes, baking: baking bread, cakes and sweet things
dinner ideas, what to cook, meal prep: recipes and cooking
allotment, plants, planting, vegetables, garden: gardening and growing vegetables
moisturiser, moisturizer, acne, sunburn: skincare and creams
puppy, puppies, kitten, dog walking: training and caring for a pet
musical instruments, piano, chords, songs: learning and playing music
`;

const subjects = SUBJECTS.trim()
  .split("\n")
  .map((line) => {
    const [words, about] = line.split(": ");
    return { words: words.split(", "), about };
  });

/**
 * "tantrums" becomes "tantrums, raising young children, crying and parents".
 * Null when the search is not about a listed subject.
 */
export function explainSubject(query: string): string | null {
  const text = ` ${query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const match = subjects.find(({ words }) =>
    words.some((word) => text.includes(` ${word} `))
  );
  return match ? `${query}, ${match.about}` : null;
}
