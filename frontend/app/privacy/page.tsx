import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy - LeanPlate" };

export default function PrivacyPage() {
  return (
    <main className="app-shell app-shell--text">
      <header className="page-header">
        <h1>Privacy</h1>
        <Link className="text-link" href="/">Back to app</Link>
      </header>
      <div className="view">
        <p className="view-note">Last updated: January 2, 2027</p>

        <section className="view-section">
          <h2>Your account</h2>
          <p>LeanPlate is a demo with personal accounts. You log in with Google, or with your email and a password.</p>
          <p>Other users cannot see or change your data.</p>
          <p>The owner of LeanPlate runs the database, so the owner can see what is in it. The owner cannot see your password.</p>
        </section>

        <section className="view-section">
          <h2>What we save</h2>
          <p>We save this in our database at Supabase, under your account:</p>
          <ul>
            <li>Login data: your email, when you joined and logged in, and a scrambled form of your password if you set one. With Google, also your name and a link to your Google picture. We do not get your Google password.</li>
            <li>Login security data: your internet (IP) address and browser type.</li>
            <li>Meals you save: food names, grams, calories, protein, carbs, fats, meal type, time, price, and the photo if there is one.</li>
            <li>Settings: sex, age, height, weight, activity, goal, units, and your own calorie number if you set one.</li>
            <li>Weigh-ins: your weight and the time.</li>
            <li>Foods list: names, nutrition, prices, likes and dislikes.</li>
            <li>Meal plans you save: the meals, budget and daily targets.</li>
            <li>Coach chat: the last 20 messages, yours and the coach&apos;s together. They are saved when the coach answers. Long replies are cut. Older messages are dropped when new ones come.</li>
            <li>Daily use: how many AI requests, photo uploads, food searches and coach messages you made on a day. We use this for the daily limits.</li>
          </ul>
          <p>A meal is not saved in our database until you press save. But your photo and text go to Google as soon as you send them for checking. This happens before you save.</p>
        </section>

        <section className="view-section">
          <h2>What stays on your device</h2>
          <p>Your browser keeps your login and your shopping list ticks. Log out removes the login. To remove the ticks too, clear this site&apos;s data in your browser.</p>
        </section>

        <section className="view-section">
          <h2>Services that get data</h2>
          <h3>Google Gemini (AI)</h3>
          <p>To guess the foods in a meal, we send your meal photo, the text you typed or spoke, and your current food list.</p>
          <p>To make a meal plan, we send your daily calorie, protein, carbs and fat targets, your budget, your meal slots, the names of your foods with likes and dislikes, and the dishes and foods you locked.</p>
          <p>When you chat with the coach, we send your message and the saved chat messages. To answer, the AI can also get:</p>
          <ul>
            <li>Today&apos;s meals: names, meal types, foods, grams, nutrition, times and prices.</li>
            <li>Your goal, and your daily and weekly targets.</li>
            <li>Your nutrition totals and spending for each of the last 7 or 30 days.</li>
            <li>Your weigh-ins for the last 7 or 30 days, with the times.</li>
            <li>Your newest saved meal plan: the meals, prices, budget, daily targets, settings of the plan and when you saved it.</li>
          </ul>
          <p>For the coach, we do not attach your photos, email, name, sex, age or height. Google still gets them if you type or say them in the chat. The coach can send your saved meals, weight, goal and meal plan to Google even if you do not type or say them. If you do not want this, do not use the coach.</p>
          <h3>Tavily (web search)</h3>
          <p>The AI can look up a branded or packaged food. Tavily then gets the search words the AI writes. These are usually the brand and product name, but they could include words from your text.</p>
          <p>For meal plans, we also search for general market prices. Those searches have none of your data.</p>
          <h3>USDA FoodData Central (food numbers)</h3>
          <p>It gets the words typed in food search, and ingredient names for meal plans.</p>
          <h3>Google login and email</h3>
          <p>If you log in with Google, Google knows that you use LeanPlate. Emails to confirm your account or set a new password are sent through Gmail, so Google gets your email address and those emails.</p>
          <h3>Voice typing</h3>
          <p>When you tap the mic, your browser turns your speech into text. The browser may send the audio to its maker, such as Google or Apple. We do not control what they do with it. LeanPlate does not get or save the audio.</p>
          <p>The words go in the message box. When you send them, we handle them like typed text. If you do not want this, type instead.</p>
          <h3>Companies that run the app</h3>
          <p>Vercel runs the screens. Render runs the server. Supabase runs the login, and keeps the database and photos. Supabase also keeps a login log with your email, internet (IP) address and the time.</p>
          <p>The server log at Render gets a line for each request. It can include an internet (IP) address and the words typed in food search. The log also gets the web search words. When something goes wrong, it can also get food names, dish names and error details. Our code does not set how long Render keeps this log.</p>
        </section>

        <section className="view-section">
          <h2>How Google and Tavily may use it</h2>
          <p>We use Google&apos;s free tier. Google&apos;s terms say it may use what we send, and the answers, to improve its products. People who review for Google may read it.</p>
          <p>Google&apos;s documents say free-tier requests for meals and meal plans are stored for 1 day by default. This does not cover the coach chat. To check for misuse, Google says it keeps what we send, and the answers, for 55 days. Other use to improve its products can last longer. We do not control this.</p>
          <a className="text-link" href="https://aistudio.google.com/docs/terms">Google&apos;s Gemini API terms</a>
          <p>Tavily says it may use search words to improve its service.</p>
          <a className="text-link" href="https://www.tavily.com/privacy">Tavily&apos;s privacy policy</a>
          <p><strong>Do not send photos of faces, IDs or documents. Do not send private or health details, also not in the coach chat.</strong></p>
        </section>

        <section className="view-section">
          <h2>Photos</h2>
          <p>We send and save the original photo file. Your phone may add hidden details to it, such as the place it was taken. We do not remove them.</p>
          <p>Saved photos go to private storage. A daily job deletes photos older than 7 days, so a photo is usually gone by about day 8. If the job fails, photos can stay until it works again.</p>
          <p>The meal&apos;s food names and numbers stay after the photo is gone.</p>
        </section>

        <section className="view-section">
          <h2>How to delete data</h2>
          <p>Your data stays until you delete it. Only photos and old chat messages are deleted automatically.</p>
          <p>To delete everything, open Settings and tap Delete my account. This deletes your account, meals, photos, weigh-ins, foods, meal plans, coach chat and settings. You cannot undo it.</p>
          <p>You can also delete single foods and saved plans in the app. To delete one meal or weigh-in, a photo sooner, or your coach chat without deleting your account, email us from the email of your account. For a meal, weigh-in or photo, include the date and time:</p>
          <a className="text-link" href="mailto:michaelangelosamson91@gmail.com">michaelangelosamson91@gmail.com</a>
          <p>Some copies can stay after that: what Google and Tavily already got, the logs at Render and Supabase, and backups of the database. We cannot delete the copies at Google or Tavily.</p>
        </section>

        <Link className="text-link" href="/terms">Read the terms</Link>
      </div>
    </main>
  );
}
