import type { Place } from "../art";

// What people ask about each page, and how it's done. *Stars* go round words that are really on the site: test/guide.test.ts checks they still are.
// One line is an answer. Several are steps, in order.
export type Answer = [question: string, ...steps: string[]];
export const ANSWERS: Record<Place, { what: string; answers: Answer[] }> = {
  study: { what: "A timer for anything: studying, editing, the gym. It stays beside every page.", answers: [
    ["How do I start a session?", "Type what you're doing, or leave it empty.", "Under *Counts towards*, pick a goal, or *No goal*.", "Press *Start focusing*. After the round you get a break."],
    ["Next round or new session?", "*Start round* carries on with the same session. *New session* starts a fresh one at round 1, for the same goal. You can rename it under *Today's sessions*."],
    ["Can I change the 25 minutes?", "Open *Change the lengths* at the bottom of Focus.", "Type your own minutes for studying and breaks.", "Press *Save*. A round that's already going keeps its length."],
    ["I forgot to start the timer. Can I add the time?", "Open *Forgot the timer? Add your time* on Focus.", "Type what you did and how long it took, like 1.5 hours at the gym.", "Press *Add the time*. If you made a mistake, remove or rename it under *Today's sessions*."],
    ["Do I have to keep the page open?", "No. The round keeps counting if you close it, and stops by itself at the end. *Pause* stops the count. *End* finishes early and keeps the time you did."],
    ["How do I focus with a friend?", "Start your session.", "Under *Focus together*, press *Ask* beside their name. If they're already going, press *Join* instead.", "You're both on the same timer, and each of you gets your own minutes."],
  ] },
  today: { what: "Everything you set for today, your classes, and how your friends are doing.", answers: [
    ["How do I tick something off?", "Press the circle beside it, and press again to undo. A goal with a set time ticks itself once you've put the time in."],
    ["I studied without the timer. How do I add it?", "Find that goal on Today.", "Type how many minutes in its box.", "Press *Add minutes*. Friends can see it was added by hand.", "For anything that isn't a goal, use *Forgot the timer? Add your time* on Focus."],
    ["How do streaks work?", "Finish everything you set for the day and your streak goes up by one. Miss a day and it starts again. Days with nothing set don't count either way."],
    ["Where are my assignments?", "Connect Google Classroom on Today. They're under *Assignments*, sorted into *Upcoming*, *Left to do* and *Missed*. Click one to open it in Classroom.", "Handing one in at Classroom takes it off. If your teacher only posted a file, press *Done* yourself."],
    ["What does the bell do?", "It opens *Notifications*: friend requests, hits, new and missed assignments, exams that are close, and new badges. The number is how many are new. Opening one reads it, and *Read all* clears the number."],
    ["I forgot to tick something on another day", "Open *Yesterday* on the Today page, or *Older days* at the bottom of To do, and tick it there. You can change any day, any time."],
  ] },
  todo: { what: "Everything still to do, day by day, with your plans in it.", answers: [
    ["What's the difference between a goal, a to-do and a plan?", "A goal is something you keep up, like the gym 3 days a week. A to-do is one thing to do once. A plan is for something big: the AI splits it into days for you."],
    ["How do I add something?", "Type it in the line under the day you want, then press *Add*. For something with no date, use the line under *Short-term*."],
    ["Can I add a whole list at once?", "Yes. Open *Add a list with AI*, paste the list and press *Read my list*, or press *Use a screenshot*.", "Check the names, dates and times. Untick what you don't want.", "Untick *Show these on my calendar* if they should only be on your to-do list, then press *Add all*."],
    ["Can it be on several days, or remind me?", "Yes. Press *Edit* beside it, or *Time, more days* when you add it. Pick its *Last day*, a *Start time* and *End time*, and a *Reminder*.", "For reminders on your phone or computer, turn on notifications under *You*."],
    ["How do I stop something repeating, or delete its days?", "Press *Edit* and untick *Repeat every week*. The days before it stay as they were.", "To delete instead, press *Delete* and pick only that day, that day *and all after it*, or all of them."],
    ["Can I keep a to-do off my calendar?", "Yes. Press *Edit* and untick *Show it on my calendar*. It stays on your list."],
    ["Do I have to tick every topic in a plan?", "No. Press the circle beside the plan's name and the whole day is done."],
  ] },
  goals: { what: "What you want to keep up, and bigger things to reach by a date.", answers: [
    ["How do I add a goal?", "Open *Add another goal* and say what it is.", "Pick *Tick it off*, or *Spend a set time on it*.", "Pick the days, and who can see it."],
    ["How do I change or delete one?", "Press *Change* beside it.", "Change what you like and save, or press *Remove now*.", "New days and times start tomorrow, so today's streak stays fair."],
    ["What's a long-term goal?", "Something to reach by a date, like passing your semester. Open *Add a long-term goal*, then measure it with *Steps to tick off* or *Hours of focus*."],
  ] },
  planner: { what: "Say what you want done and by when, and AI writes a plan for each day.", answers: [
    ["How do I plan for my exams?", "Pick *My exams*, then add each exam's date and how hard you find it.", "Under each exam, add its own lectures if you have them.", "Press *Plan my exams*. Harder ones get more days.", "Read it through, then press *Use this plan*. Nothing starts until you do."],
    ["Can I plan something that isn't an exam?", "Yes: the gym, a video, a book. Pick *Something else*, say what you want and how long you have, and press *Research and write my plan*."],
    ["Can it use my lectures?", "Yes. Under *Your lectures*, or under each exam, add PDFs, Word files or PowerPoints, or press *Pick from Classroom*. Assignments your teacher attached are there too. Long and hard ones get more time.", "Click a topic's name to open the lecture it's from. That works for files from Classroom or Google Drive."],
    ["Why do some days get more time?", "Free days get more, and days with classes, to-dos, exams, goals or other plans get less. Keep your *Timetable* and *To do* up to date and it follows from the next day."],
    ["What if a goal and a plan cover the same thing?", "The planner says so in the new plan's chat and asks what you want: keep it in both, only revise it here, or leave it out."],
    ["How do I change a plan?", "Open the plan and tell it in the chat, like “I was sick for two days” or “make it 6 weeks”. It only changes days you haven't started."],
    ["Can a plan start tomorrow, or later?", "Yes. Pick its *First day* just before you press *Use this plan*, or tell it in the chat, like “start from tomorrow”. That works after starting it too, as long as you haven't done anything from it yet."],
    ["What if I miss a day?", "The plan fixes itself. The time you missed is shared over the days left, and if it doesn't fit any more, it asks you what to do."],
  ] },
  calendar: { what: "Exams, dates and things you do every week.", answers: [
    ["How do I add an exam?", "Press its day on the calendar.", "Open *Add an exam on this day* and fill it in.", "Press *Add the exam*. If you have an exam plan, it moves along with the date."],
    ["How do I add something that happens every week?", "Press a day and type it, like laundry.", "Press *Repeat* and pick the days.", "Press *Add*."],
    ["Can I add a lot of dates at once?", "Yes. Open *Add a list with AI*, then paste a message or press *Use a screenshot*. Check the dates and press *Add all*.", "Anything with no date goes on the day you have open. You can change that before you add it."],
    ["Why isn't my study plan here?", "So the calendar doesn't get crowded. If you want it here, open the plan and ask for it in the chat."],
  ] },
  timetable: { what: "Your classes for the week. Each day's classes show on Today too.", answers: [
    ["How do I add my timetable?", "Press *Upload a photo* and pick a photo or screenshot of it. Or type your classes and press *Make my timetable*.", "Check that it's right. Press a class to fix it.", "Press *Save my timetable*."],
    ["A class moved. How do I change it?", "Press the class and change it, or type it in the chat, like “Physics moved to 3 on Tuesday”. Then press *Save my timetable*."],
  ] },
  week: { what: "Your graphs, the leaderboard and last week's recap.", answers: [
    ["How does the leaderboard work?", "Whoever focused longest is first. Groups have their own ranking with points: 10 for an hour, 10 for a finished day, and up to 7 for your streak. Groups start again every Monday."],
    ["How do I share my recap?", "Open *Your week* at the top of the page.", "On the last card, press *Add to story*. Friends can see it for 24 hours."],
  ] },
  friends: { what: "See who's focusing, join them, or bonk them.", answers: [
    ["How do I add a friend?", "Search for their name or @username under *Find someone*.", "Press *Add friend* and wait for them to accept.", "Not on here yet? Press *Copy link* and send it to them."],
    ["How do I hit someone?", "Press *Hit* beside a friend and pick a bonk, a scratch or a slipper. The button only shows when they have something unfinished and aren't focusing. It lands when they next open the site."],
    ["How do I stop getting hit?", "Finish your day, or be focusing. You can only be hit once a day. To hit back, finish your own day first."],
    ["How do I make a study group?", "Open *Make a study group* and give it a name.", "Pick the friends you want in it.", "Press *Make the group*. They join once they accept."],
    ["How do I remove a friend?", "Open *Remove a friend* on the Friends page and press *Remove friend* beside their name. They aren't told."],
  ] },
  cat: { what: "A cat for your computer, with your timer in it.", answers: [
    ["How do I get it?", "Download the one for your computer from the Desk Cat page.", "Open it, move your mouse to it and press *Connect*.", "Press *Allow* on the page that opens. Now its timer and this one are the same."],
    ["Can I move it, or keep it open?", "Drag it to any edge of your screen. Press the pin to keep it open. The pin is orange when it's on."],
    ["How do I hide it, or turn the sounds off?", "Click the small cat by your computer's clock. Its menu has *Hide Desk Cat*, *Sounds* and *Quit*."],
    ["How do I update it?", "When there's a new version, an *Update* button shows up on it. Press it and it does the rest."],
  ] },
  profile: { what: "Your badges, your story and all your settings.", answers: [
    ["Who can see what I do?", "Your friends and study groups. To change that, pick *Only me* under *Who can see your streak, hours and badges?* Each goal has its own setting too, on Goals."],
    ["How do I get notifications on my phone?", "Open this site on your phone and go to You.", "On an iPhone, press Share, then Add to Home Screen, and open it from there.", "Press *Turn on* beside the line about notifications, and allow it."],
    ["I stay up late. When does my new day start?", "At 4am, unless you choose another time under *When does your new day start?* Until then it's still the day before: your goals, to-dos, plans and streak wait for you, and “tomorrow” starts at that time too."],
    ["How do I switch to dark mode?", "Go to *Light or dark* on the You page and pick *Dark*."],
    ["How do I change my username?", "Type a new one under *Username* and press *Change it*. We email you a PIN to check it's you."],
  ] },
};
export const ORDER: [string, Place[]][] = [["Most days", ["today", "study", "todo", "goals"]], ["When there's a lot coming up", ["planner", "calendar", "timetable"]], ["With friends", ["friends", "week"]], ["The rest", ["cat", "profile"]]];
