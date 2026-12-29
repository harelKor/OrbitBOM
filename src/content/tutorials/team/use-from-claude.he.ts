import { hebrew } from "@/lib/tutorials/types";

// Claude answers in English, so the messages it relays from OrbitParts' tools stay English here.
export default hebrew({
  slug: "use-from-claude",
  title: "שימוש ב-OrbitParts מה-Claude שלכם",
  summary: "חברו את OrbitParts ל-Claude שלכם, ואז בקשו ממנו במילים פשוטות למצוא חלקים, להגדיר חומרים ומכונות, למלא מלאי ועוד. ‏Claude מראה כל שינוי קודם ועושה אותו רק אחרי שאתם מסכימים.",
  open: "יצירת קישור מחבר בפרופיל",
  keywords: ["Claude", "מחבר", "connector", "AI", "MCP", "קישור מחבר", "לבקש מ-Claude", "תצוגה מקדימה", "בינה מלאכותית"],
  intro: `ל-OrbitParts יש מחבר ל-**Claude** (עוזר ה-AI של Anthropic). אחרי שמוסיפים אותו ל-Claude שלכם, אפשר לשאול דברים כמו *Which parts in Drivetrain still have no machine?* או *Set CNC as Process 1 for every 5 mm aluminum plate in Drivetrain*, ו-Claude קורא ומשנה את OrbitParts בשבילכם.

‏Claude עובד **בשמכם**: הוא יכול לשנות רק מה שהצוות שלכם יכול לשנות באפליקציה, וכל שינוי שהוא עושה מופיע ב**יומני AI**.`,
  steps: [
    {
      title: "יצירת קישור המחבר שלכם",
      body: `ב**פרופיל**, מצאו את **שימוש ב-OrbitParts מתוך Claude**. הקלידו תווית שתזהו (למשל *המחשב הנייד שלי*) ולחצו **יצירת קישור מחבר**.

לחצו **העתקה** מיד: הקישור מוצג **רק פעם אחת**, וכל מי שיש לו אותו יכול לערוך את ה-BOM בשמכם. שמרו אותו לעצמכם.`,
    },
    {
      title: "הוספה ל-Claude",
      body: `1. ב-Claude (באתר או באפליקציה למחשב), פתחו **Settings → Connectors → Add custom connector**.
2. קראו לו **OrbitParts** והדביקו את הקישור שלכם כ-URL. השאירו את שדות ה-OAuth ריקים.
3. בצ'אט, הפעילו את **OrbitParts** מתפריט הכלים.

התחילו בשאלה שרק קוראת, כמו *Which parts in Intake are still Not Started?*`,
    },
    {
      title: "בקשו שינוי, בדקו את התצוגה המקדימה",
      body: `בקשו במילים פשוטות, למשל *Set the material of every 1/8" plate in Intake to 6061 aluminum*. (אפשר לכתוב ל-Claude גם בעברית.)

‏Claude אף פעם לא משנה שום דבר מיד. קודם הוא מקבל **תצוגה מקדימה** של בדיוק אילו חלקים ישתנו ואיך, ומראה לכם אותה. קראו אותה.`,
    },
    {
      title: "אמרו כן כדי להחיל",
      body: `רק כשאתם מסכימים Claude מחיל את השינוי, עם קוד חד-פעמי מהתצוגה המקדימה. הקוד תקף 15 דקות ומתאים רק לשינוי המדויק הזה; כל דבר אחר צריך תצוגה מקדימה חדשה. שינוי של יותר מ-50 חלקים צריך עוד כן ברור אחד מכם.

חלק מהשינויים מחכים אז ב**בדיקת AI** שהמתכנן של החלק יאשר: הגדרות של חומרים ותהליכים של חלקים, ועריכות של פריטי מלאי קיימים. פריטי מלאי חדשים נוספים מיד.`,
    },
    {
      title: "לבדוק ולבטל אם צריך",
      body: "כל שינוי ש-Claude מחיל מופיע ב**יומני AI** (בחלונית השמאלית), עם השם של Claude, השם שלכם, והערך הישן ← החדש של כל שדה. כדי להחזיר אותו, בקשו מ-Claude לבטל אותו, או לחצו **ביטול שינוי** בשורה שלו שם. ראו [מה Claude שינה](/tutorials/team/ai-logs).",
    },
    {
      title: "איבדתם מחשב נייד? בטלו את הקישור",
      body: "הקישורים שלכם מופיעים מתחת לתיבה, כל אחד עם מתי נוצר ומתי השתמשו בו לאחרונה. **ביטול** עוצר אחד מיד; צרו קישור חדש למכשיר הבא.",
    },
  ],
  tips: [
    "בקשו מ-Claude קודם לקרוא ורק אחר כך לשנות: *Show me the parts in Shooter without a material* לפני *Set them all to 6061*.",
    "‏Claude יכול גם לחפש קישורי מוצר ומחירים לחלקי COTS, למלא מפרט של מלאי, לקשר חלקי BOM לפריטי מלאי, לסמן שלבי הרכבה ולהציע מה לבדוק ב-QA של חלק (*What should we check on the parts of Intake?*), תמיד בתוך ההרשאות של הצוות שלכם.",
    "‏Claude יכול גם להגיב בעמוד ה-CAD: *Review Intake and comment what you find*, או *Sum up this Slack talk on Robot B*. התגובות שלו מופיעות בשם **Claude**, עם מי שביקש, ועונים להן כמו לכל תגובה.",
  ],
  troubleshoot: [
    {
      problem: "“Invalid or revoked OrbitParts token. Make a new one on your profile page.”",
      fix: "הקישור בוטל או הוקלד לא נכון. צרו קישור מחבר חדש ב**פרופיל** והחליפו את ה-URL בהגדרות המחבר של Claude.",
    },
    {
      problem: "“Ask an admin to put you on a team (Build or CAD) to make changes.”",
      fix: "ל-Claude יש את ההרשאות שלכם, ואתם במצב קריאה בלבד. בקשו ממנהל לקבוע את הצוות שלכם ב**חברי צוות**.",
    },
    {
      problem: "“The confirm_token doesn't match these arguments or has expired. Preview again.”",
      fix: "עברו יותר מ-15 דקות, או שהשינוי שהתבקש הוא לא בדיוק זה שהוצג. אמרו ל-Claude להציג תצוגה מקדימה שוב, בדקו אותה, ואמרו כן.",
    },
    {
      problem: "‏Claude אומר “Only the CAD Team can …”",
      fix: "הכלי הזה צריך את אותו צוות כמו הכפתור באפליקציה. בקשו מחבר CAD לעשות את זה מה-Claude שלו, או באפליקציה.",
    },
  ],
});
