/**
 * Bluebook (21st ed.) reference tables: US reporters (Table T1), courts (T1/T7), case-name
 * abbreviations (Table T6), months (Table T12), common law reviews (Table T13), signals (Rule 1.2 / B1.2),
 * and Bluebook page-span shortening (Rule 3.2(a)).
 */

/** Standard US federal, regional, and state reporters (Table T1). */
export const US_REPORTERS = [
	// Supreme Court
	'U.S.', 'S. Ct.', 'L. Ed. 2d', 'L. Ed.',
	// Federal appellate & district
	'F.4th', 'F.3d', 'F.2d', 'F.', "F. App'x",
	'F. Supp. 3d', 'F. Supp. 2d', 'F. Supp.', 'F.R.D.', 'B.R.', 'Fed. Cl.', 'Vet. App.', 'M.J.',
	// Regional
	'A.3d', 'A.2d', 'A.',
	'N.E.3d', 'N.E.2d', 'N.E.',
	'N.W.2d', 'N.W.',
	'P.3d', 'P.2d', 'P.',
	'S.E.2d', 'S.E.',
	'S.W.3d', 'S.W.2d', 'S.W.',
	'So. 3d', 'So. 2d', 'So.',
	// Major state official reporters
	'Cal. 5th', 'Cal. 4th', 'Cal. 3d', 'Cal. 2d', 'Cal.', 'Cal. Rptr. 3d', 'Cal. Rptr. 2d', 'Cal. Rptr.',
	'N.Y.3d', 'N.Y.2d', 'N.Y.', 'N.Y.S.3d', 'N.Y.S.2d', 'N.Y.S.',
	'Ill. 2d', 'Ill.', 'Mass.', 'N.J.', 'Pa.', 'Ohio St. 3d', 'Ohio St. 2d', 'Tex.', 'Va.', 'Wash. 2d', 'Wis. 2d',
] as const;

/** Reporters that uniquely identify the U.S. Supreme Court (omit court name in parenthetical per R 10.4(a)). */
export const SCOTUS_REPORTERS = new Set(['U.S.', 'S. Ct.', 'L. Ed.', 'L. Ed. 2d']);

/** Common Bluebook Table T6 abbreviations for words in case names used in citations. */
export const T6_ABBREVIATIONS: Record<string, string> = {
	Academy: 'Acad.',
	Administrative: 'Admin.',
	Administration: 'Admin.',
	Administrator: "Adm'r",
	Agriculture: 'Agric.',
	Agricultural: 'Agric.',
	America: 'Am.',
	American: 'Am.',
	Associate: 'Assoc.',
	Association: "Ass'n",
	Authority: 'Auth.',
	Automobile: 'Auto.',
	Avenue: 'Ave.',
	Bankruptcy: 'Bankr.',
	Board: 'Bd.',
	Brotherhood: 'Bhd.',
	Building: 'Bldg.',
	Business: 'Bus.',
	Center: 'Ctr.',
	Central: 'Cent.',
	Chemical: 'Chem.',
	Commission: "Comm'n",
	Commissioner: "Comm'r",
	Committee: 'Comm.',
	Communication: "Commc'n",
	Communications: "Commc'ns",
	Community: 'Cmty.',
	Company: 'Co.',
	Consolidated: 'Consol.',
	Construction: 'Constr.',
	Cooperative: 'Coop.',
	Corporation: 'Corp.',
	Corrections: 'Corr.',
	County: 'Cnty.',
	Department: "Dep't",
	Development: 'Dev.',
	Distribution: 'Distrib.',
	District: 'Dist.',
	Division: 'Div.',
	Eastern: 'E.',
	Education: 'Educ.',
	Educational: 'Educ.',
	Electric: 'Elec.',
	Electrical: 'Elec.',
	Electronic: 'Elec.',
	Employee: 'Emp.',
	Employment: 'Emp.',
	Engineering: "Eng'g",
	Enterprise: 'Enter.',
	Enterprises: 'Enters.',
	Environment: "Env't",
	Environmental: "Env't",
	Equipment: 'Equip.',
	Exchange: 'Exch.',
	Executive: 'Exec.',
	Federal: 'Fed.',
	Federation: "Fed'n",
	Financial: 'Fin.',
	Foundation: 'Found.',
	General: 'Gen.',
	Government: "Gov't",
	Guaranty: 'Guar.',
	Hospital: 'Hosp.',
	Housing: 'Hous.',
	Incorporated: 'Inc.',
	Indemnity: 'Indem.',
	Independent: 'Indep.',
	Industrial: 'Indus.',
	Industry: 'Indus.',
	Industries: 'Indus.',
	Information: 'Info.',
	Institute: 'Inst.',
	Insurance: 'Ins.',
	International: "Int'l",
	Investment: 'Inv.',
	Laboratory: "Lab'y",
	Liability: 'Liab.',
	Limited: 'Ltd.',
	Litigation: 'Litig.',
	Machine: 'Mach.',
	Management: 'Mgmt.',
	Manufacturer: 'Mfr.',
	Manufacturing: 'Mfg.',
	Market: 'Mkt.',
	Marketing: 'Mktg.',
	Medical: 'Med.',
	Memorial: "Mem'l",
	Metropolitan: 'Metro.',
	Municipal: 'Mun.',
	Mutual: 'Mut.',
	National: "Nat'l",
	Northern: 'N.',
	Organization: 'Org.',
	Pacific: 'Pac.',
	Partnership: "P'ship",
	Pharmaceutical: 'Pharm.',
	Product: 'Prod.',
	Products: 'Prods.',
	Production: 'Prod.',
	Property: 'Prop.',
	Protection: 'Prot.',
	Public: 'Pub.',
	Publishing: "Publ'g",
	Railroad: 'R.R.',
	Railway: 'Ry.',
	Refining: 'Ref.',
	Regional: "Reg'l",
	Rehabilitation: 'Rehab.',
	Resources: 'Res.',
	Savings: 'Sav.',
	School: 'Sch.',
	Science: 'Sci.',
	Secretary: "Sec'y",
	Security: 'Sec.',
	Securities: 'Sec.',
	Service: 'Serv.',
	Services: 'Servs.',
	Society: "Soc'y",
	Southern: 'S.',
	Steamship: 'S.S.',
	Street: 'St.',
	Subcommittee: 'Subcomm.',
	Surety: 'Sur.',
	System: 'Sys.',
	Systems: 'Sys.',
	Technology: 'Tech.',
	Telecommunication: 'Telecomm.',
	Telecommunications: 'Telecomms.',
	Telephone: 'Tel.',
	Television: 'Television',
	Transport: 'Transp.',
	Transportation: 'Transp.',
	University: 'Univ.',
	Utility: 'Util.',
	Utilities: 'Utils.',
	Western: 'W.',
};

/** Table T12 month abbreviations (May, June, July are NEVER abbreviated; Sept. takes 4 letters). */
export const T12_MONTHS: Record<string, string> = {
	January: 'Jan.',
	February: 'Feb.',
	March: 'Mar.',
	April: 'Apr.',
	May: 'May',
	June: 'June',
	July: 'July',
	August: 'Aug.',
	September: 'Sept.',
	October: 'Oct.',
	November: 'Nov.',
	December: 'Dec.',
};

export const T12_WRONG_ABBRS: Record<string, string> = {
	'Sep.': 'Sept.',
	'Jun.': 'June',
	'Jul.': 'July',
	'May.': 'May',
	'Jan': 'Jan.',
	'Feb': 'Feb.',
	'Mar': 'Mar.',
	'Apr': 'Apr.',
	'Aug': 'Aug.',
	'Sept': 'Sept.',
	'Oct': 'Oct.',
	'Nov': 'Nov.',
	'Dec': 'Dec.',
};

/** Bluebook Rule 1.2 / B1.2 introductory signals (longest first for prefix matching). */
export const SIGNALS = [
	'See, e.g.,',
	'See generally',
	'See also',
	'But see',
	'But cf.',
	'Compare',
	'Contra',
	'Accord',
	'E.g.,',
	'See',
	'Cf.',
] as const;

/** Common Bluebook Table T13 periodicals (used for recognition and Whitepages Small Caps formatting). */
export const COMMON_JOURNALS = [
	'Harv. L. Rev.', 'Yale L.J.', 'Stan. L. Rev.', 'Colum. L. Rev.', 'U. Chi. L. Rev.',
	'Geo. L.J.', 'Mich. L. Rev.', 'Va. L. Rev.', 'Calif. L. Rev.', 'N.Y.U. L. Rev.',
	'U. Pa. L. Rev.', 'Tex. L. Rev.', 'Duke L.J.', 'Cornell L. Rev.', 'Nw. U. L. Rev.',
	'Vand. L. Rev.', 'UCLA L. Rev.', 'Minn. L. Rev.', 'Notre Dame L. Rev.', 'Harv. C.R.-C.L. L. Rev.',
	'B.U. L. Rev.', 'Emory L.J.', 'Fordham L. Rev.', 'Iowa L. Rev.', 'Wash. U. L. Rev.',
	'Sup. Ct. Rev.', 'A.B.A. J.', 'J. Legal Stud.', 'Law & Contemp. Probs.',
] as const;

/** Common reporter spacing errors (Rule 6.1(a): adjacent single capitals close up; single cap + longer abbr gets a space). */
export const SPACING_FIXES: [RegExp, string, string][] = [
	[/\bS\.Ct\./g, 'S. Ct.', 'Rule 6.1(a): insert a space between single capital "S." and longer abbreviation "Ct."'],
	[/\bL\.Ed\.\s*2d\b/g, 'L. Ed. 2d', 'Rule 6.1(a): insert spaces in "L. Ed. 2d"'],
	[/\bL\.Ed\./g, 'L. Ed.', 'Rule 6.1(a): insert a space in "L. Ed."'],
	[/\bF\.Supp\.\s*3d\b/g, 'F. Supp. 3d', 'Rule 6.1(a): insert spaces in "F. Supp. 3d"'],
	[/\bF\.Supp\.\s*2d\b/g, 'F. Supp. 2d', 'Rule 6.1(a): insert spaces in "F. Supp. 2d"'],
	[/\bF\.Supp\./g, 'F. Supp.', 'Rule 6.1(a): insert a space in "F. Supp."'],
	[/\bF\.\s+2d\b/g, 'F.2d', 'Rule 6.1(a): close up "F.2d" (single capital + ordinal)'],
	[/\bF\.\s+3d\b/g, 'F.3d', 'Rule 6.1(a): close up "F.3d" (single capital + ordinal)'],
	[/\bF\.\s+4th\b/g, 'F.4th', 'Rule 6.1(a): close up "F.4th" (single capital + ordinal)'],
	[/\bU\.\s+S\.\s*C\./g, 'U.S.C.', 'Rule 6.1(a): close up adjacent single capitals in "U.S.C."'],
	[/\bU\.\s+S\.(?=\s+\d|\s+Const\.)/g, 'U.S.', 'Rule 6.1(a): close up adjacent single capitals in "U.S."'],
	[/\bC\.\s+F\.\s+R\./g, 'C.F.R.', 'Rule 6.1(a): close up adjacent single capitals in "C.F.R."'],
	[/\bS\.\s+D\.\s+N\.\s+Y\./g, 'S.D.N.Y.', 'Rule 6.1(a): close up adjacent single capitals in "S.D.N.Y."'],
	[/\bE\.\s+D\.\s+N\.\s+Y\./g, 'E.D.N.Y.', 'Rule 6.1(a): close up adjacent single capitals in "E.D.N.Y."'],
	[/\bD\.\s+C\.\s+Cir\./g, 'D.C. Cir.', 'Rule 6.1(a): close up "D.C." with a space before "Cir."'],
	[/\bN\.\s+Y\.\s+U\./g, 'N.Y.U.', 'Rule 6.1(a): close up adjacent single capitals in "N.Y.U."'],
];

/**
 * Bluebook Rule 3.2(a) page span shortening:
 * Drop repetitious digits from the second page number, ALWAYS retaining at least the last two digits
 * (e.g. 193–195 → 193–95; 1024–1029 → 1024–29; 100–102 → 100–02; 483–501 stays 483–501).
 */
export function shortenBluebookSpan(start: string, end: string): string {
	if (start.length !== end.length || start.length < 3) return `${start}–${end}`;
	const s = Number(start);
	const e = Number(end);
	if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return `${start}–${end}`;
	let shared = 0;
	while (shared < start.length - 2 && start[shared] === end[shared]) shared++;
	const shortEnd = end.slice(shared);
	return `${start}–${shortEnd.length < 2 ? end.slice(-2) : shortEnd}`;
}

/** Escape regex metacharacters. */
export function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Title-case minor words (Rule 8(a): articles, short conjunctions, short prepositions ≤ 4 letters). */
export const MINOR_WORDS = new Set([
	'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into',
	'nor', 'of', 'off', 'on', 'onto', 'or', 'over', 'per', 'so', 'the', 'to', 'up', 'via', 'with',
]);
