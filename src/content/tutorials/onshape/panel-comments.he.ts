import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "panel-comments",
  title: "תגובה על התכנון מתוך Onshape",
  summary: "כתבו תגובה על מערכת ישר מחלונית OrbitBOM בזמן שאתם מסתכלים על ה-CAD ב-Onshape, עם צילום של המודל, וענו או סמנו את התגובות שכבר שם.",
  keywords: ["תגובה", "תגובות", "הערה על התכנון", "חלונית", "צילום מסך", "סימון", "Design Review", "מנטור", "Onshape"],
  intro: "עמוד ה-**Comments** בחלונית הוא לכתיבה ולתשובה על תגובות בזמן שהמודל פתוח ב-Onshape לידו. אין לו תצוגת תלת-ממד משלו: התגובות הן אותן תגובות שעמוד ה-CAD מראה, אז כל מה שנכתב כאן נראה גם שם (ראו [תגובה על ה-CAD](/tutorials/cad/cad-comments)).",
  steps: [
    {
      title: "פתיחת Comments בחלונית",
      body: "ב-assembly או Part Studio מקושרים, פתחו את חלונית **OrbitBOM** ולחצו **Comments**. המספר הכתום לידו הוא כמה תגובות עדיין פתוחות שם.",
    },
    {
      title: "לכתוב מה צריך להשתנות",
      body: `לחצו **+ Add comment** והקלידו ב-**What should change?**. ב-assembly הראשי של כל הרובוט, קודם בחרו לאן היא הולכת (**Whole robot** או מערכת).

ב-Final של מערכת, שורה אומרת על איזו גרסת Onshape התגובה נכתבת (*On Onshape version V12*). **Newer than the BOM** אומר שהתכנון התקדם מאז ה-Update BOM האחרון; זה בסדר.`,
    },
    {
      title: "הוספת צילום של המודל",
      body: `תמונה אומרת יותר ממילים. לחצו \`Win Shift S\` (במק \`Cmd Ctrl Shift 4\`) וגררו על החלק של Onshape שרוצים להראות, ואז לחצו על החלונית ולחצו \`Ctrl V\` (‏\`Cmd V\` במק). אפשר גם לגרור תמונה לתיבה **📷 Snip the model** או ללחוץ **or pick a picture**.

לחצו **Draw on it** כדי להקיף או לסמן את הבעיה, ואז **Confirm**. **Remove snip** מוריד אותה.`,
    },
    {
      title: "בחירת החלק והוספה",
      body: "אם התגובה היא על חלק אחד, בחרו אותו ברשימה שמתחת לצילום (כתוב **Not about one part** עד שבוחרים). לחצו **Add comment**. היא מופיעה מיד ברשימה שמתחת, ובעמוד ה-CAD.",
    },
    {
      title: "קריאה, תשובה וסימון של תגובות",
      body: `התגובות מקובצות לפי מערכת, כל הרובוט ראשון. כל קבוצה מראה **N open** ו-**N to check**; תגובות שנגמרו מקופלות תחת **Done**. השתמשו בשני כפתורי הסינון כדי להציג מצב אחד או Design Review אחד.

הקישו על הטקסט של תגובה כדי לפתוח אותה ולענות. לחצו **On it** ליד המצב שלה כדי לקחת אותה, ואז **✓ Done** כשזה תוקן (היא עוברת ל-**To check** למנטור), או הקישו על תווית המצב כדי לבחור כל מצב: צוות ה-CAD והכותב של התגובה יכולים; מנטור קובע **Done** או מחזיר אותה עם סיבה.

לחצו על תווית החלק של תגובה כדי לראות את המערכת שלה בתלת-ממד בתוך החלונית, עם הקצה, הפאה או הפינה המדויקים שעליהם היא מדברת מודגשים.`,
    },
  ],
  tips: [
    "תגובות על **Basepart** נכתבות על מודל ה-Basepart ולא קשורות לגרסת Onshape.",
    "לתגובות שננעצות על פאה או קצה בתלת-ממד, כתבו אותן במקום זה בעמוד ה-CAD: **CAD page** בחלונית פותח אותו בלשונית חדשה.",
    "מנהלים יכולים גם **Start DR** / **Finish DR** מכאן, כמו בעמוד ה-CAD. ראו [סקירות תכן](/tutorials/cad/design-reviews).",
  ],
  troubleshoot: [
    {
      problem: "**Add comment** נשאר על *Finding the Onshape version…*",
      fix: "החלונית שואלת באיזו גרסת Onshape אתם נמצאים. תנו לה כמה שניות; אם זה לא נגמר, לחצו על חץ החזרה ופתחו שוב את Comments.",
    },
    {
      problem: "“That picture couldn't be read.”",
      fix: "הדביקו צילום מסך רגיל (PNG או JPG). צלמו שוב עם `Win Shift S` ולחצו `Ctrl V` אחרי שלחצתם קודם על החלונית.",
    },
    {
      problem: "“Only the CAD Team or its author changes a comment's status.”",
      fix: "חברי צוות הבנייה יכולים לכתוב ולענות על כל תגובה, אבל לשנות רק את המצב של התגובות שלהם.",
    },
    {
      problem: "“That system is gone. Reopen the panel.”",
      fix: "המערכת נמחקה או נותקה ב-OrbitParts. סגרו את החלונית ופתחו אותה שוב מה-assembly.",
    },
  ],
});
