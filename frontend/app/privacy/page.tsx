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
        <p className="view-note">Last updated: January 1, 2027</p>

        <section className="view-section">
          <h2>One shared demo</h2>
          <p>LeanPlate is a demo. It has no personal accounts. Everyone uses one shared passcode and sees the same data.</p>
          <p>Anyone with the passcode can add meals and weigh-ins, and see the daily totals and the weigh-ins. They can also see and change the settings, foods and plans.</p>
          <p>Do not enter anything you want to keep private from other people with the passcode.</p>
        </section>

        <section className="view-section">
          <h2>What we save</h2>
          <p>We save this in our database at Supabase:</p>
          <ul>
            <li>Meals you save: food names, grams, calories, protein, carbs, fats, meal type, time, price, and the photo if there is one.</li>
            <li>Settings: sex, age, height, weight, activity, goal, units, and your own calorie number if you set one.</li>
            <li>Weigh-ins: your weight and the time.</li>
            <li>Foods list: names, nutrition, prices, likes and dislikes.</li>
            <li>Meal plans you save: the meals, budget and daily targets.</li>
          </ul>
          <p>A meal is not saved in our database until you press save. But your photo and text go to Google as soon as you send them for checking. This happens before you save.</p>
        </section>

        <section className="view-section">
          <h2>Wrong passcode tries</h2>
          <p>If someone types a wrong passcode, we save their internet (IP) address, the time, and a scrambled code made from what they typed. We do not save the passcode they typed.</p>
          <p>We use this to limit guessing. A try stops counting after 15 minutes. It is deleted the next time anyone&apos;s passcode is checked after that.</p>
        </section>

        <section className="view-section">
          <h2>What stays on your device</h2>
          <p>Your browser keeps the passcode and your shopping list ticks. To remove them, clear this site&apos;s data in your browser.</p>
        </section>

        <section className="view-section">
          <h2>Services that get data</h2>
          <h3>Google Gemini (AI)</h3>
          <p>To guess the foods in a meal, we send your meal photo, the text you typed and your current food list.</p>
          <p>To make a meal plan, we send your daily calorie, protein, carbs and fat targets, your budget, your meal slots, the names of your foods with likes and dislikes, and the dishes and foods you locked.</p>
          <h3>Tavily (web search)</h3>
          <p>The AI can look up a branded or packaged food. Tavily then gets the search words the AI writes. These are usually the brand and product name, but they could include words from your text.</p>
          <p>For meal plans, we also search for general market prices. Those searches have none of your data.</p>
          <h3>USDA FoodData Central (food numbers)</h3>
          <p>It gets the words typed in food search, and ingredient names for meal plans.</p>
          <h3>Companies that run the app</h3>
          <p>Vercel runs the screens. Render runs the server. Supabase keeps the database and photos.</p>
          <p>The server log at Render gets a line for each request. It can include an internet (IP) address and the words typed in food search. The log also gets the web search words. When something goes wrong, it can also get food names, dish names and error details. Our code does not set how long Render keeps this log.</p>
        </section>

        <section className="view-section">
          <h2>How Google and Tavily may use it</h2>
          <p>We use Google&apos;s free tier. Google&apos;s terms say it may use what we send, and the answers, to improve its products. People who review for Google may read it.</p>
          <p>Google&apos;s documents say its log of free-tier requests is kept for 1 day by default. Other use to improve its products can last longer. We do not control this.</p>
          <a className="text-link" href="https://aistudio.google.com/docs/terms">Google&apos;s Gemini API terms</a>
          <p>Tavily says it may use search words to improve its service.</p>
          <a className="text-link" href="https://www.tavily.com/privacy">Tavily&apos;s privacy policy</a>
          <p><strong>Do not send photos of faces, IDs or documents. Do not send private or health details.</strong></p>
        </section>

        <section className="view-section">
          <h2>Photos</h2>
          <p>We send and save the original photo file. Your phone may add hidden details to it, such as the place it was taken. We do not remove them.</p>
          <p>Saved photos go to private storage. A daily job deletes photos older than 7 days, so a photo is usually gone by about day 8. If the job fails, photos can stay until it works again.</p>
          <p>The meal&apos;s food names and numbers stay after the photo is gone.</p>
        </section>

        <section className="view-section">
          <h2>How to delete data</h2>
          <p>Meals, settings, weigh-ins, foods and plans are not deleted automatically. They stay until someone deletes them.</p>
          <p>You can delete foods and saved plans in the app. To delete meals, weigh-ins or settings, or to delete a photo sooner, email us:</p>
          <a className="text-link" href="mailto:michaelangelosamson91@gmail.com">michaelangelosamson91@gmail.com</a>
          <p>Tell us what to delete. For a meal or photo, include the date and time of the meal. There are no accounts, so we cannot tell whose data is whose without this.</p>
          <p>We delete it by hand. We cannot delete copies held by Google or Tavily.</p>
        </section>

        <Link className="text-link" href="/terms">Read the terms</Link>
      </div>
    </main>
  );
}
