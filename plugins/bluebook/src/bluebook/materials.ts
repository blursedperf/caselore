/**
 * Bluebook (21st ed.) citation templates grouped by source category.
 * Templates adapt automatically to Whitepages (law review) vs Bluepages (practitioner) mode.
 */
import type { BluebookMode } from './types';

export interface Material {
	id: string;
	group: 'Cases' | 'Constitutions & Statutes' | 'Regulations & Rules' | 'Secondary Sources' | 'Court & Legislative' | 'Short Forms';
	label: string;
	detail: string;
	ref: string;
	template: (mode: BluebookMode) => string;
}

export const MATERIALS: Material[] = [
	// Cases
	{
		id: 'case-scotus',
		group: 'Cases',
		label: 'U.S. Supreme Court case',
		detail: 'Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).',
		ref: 'R 10 / B10',
		template: (m) => (m === 'bluepages'
			? '*${Case Name}*, ${Vol} U.S. ${Page}, ${Pinpoint} (${Year}).'
			: '${Case Name}, ${Vol} U.S. ${Page}, ${Pinpoint} (${Year}).'),
	},
	{
		id: 'case-federal',
		group: 'Cases',
		label: 'Federal appellate / district case',
		detail: 'United States v. Carroll Towing Co., 159 F.2d 169, 173 (2d Cir. 1947).',
		ref: 'R 10 / B10',
		template: (m) => (m === 'bluepages'
			? '*${Case Name}*, ${Vol} ${Reporter} ${Page}, ${Pinpoint} (${Court} ${Year}).'
			: '${Case Name}, ${Vol} ${Reporter} ${Page}, ${Pinpoint} (${Court} ${Year}).'),
	},
	{
		id: 'case-state',
		group: 'Cases',
		label: 'State court case',
		detail: 'Palsgraf v. Long Island R.R., 162 N.E. 99, 100 (N.Y. 1928).',
		ref: 'R 10 / T1',
		template: (m) => (m === 'bluepages'
			? '*${Case Name}*, ${Vol} ${Reporter} ${Page}, ${Pinpoint} (${State Ct.} ${Year}).'
			: '${Case Name}, ${Vol} ${Reporter} ${Page}, ${Pinpoint} (${State Ct.} ${Year}).'),
	},
	{
		id: 'case-wl',
		group: 'Cases',
		label: 'Unreported case (Westlaw / Lexis)',
		detail: 'Smith v. Jones, No. 21-cv-01234, 2023 WL 123456, at *4 (S.D.N.Y. Jan. 15, 2023).',
		ref: 'R 10.8.1 / B10.1.4',
		template: (m) => (m === 'bluepages'
			? '*${Case Name}*, No. ${Docket No.}, ${Year} WL ${WL No.}, at *${Page} (${Court} ${Month Day, Year}).'
			: '${Case Name}, No. ${Docket No.}, ${Year} WL ${WL No.}, at *${Page} (${Court} ${Month Day, Year}).'),
	},

	// Constitutions & Statutes
	{
		id: 'us-const-art',
		group: 'Constitutions & Statutes',
		label: 'U.S. Constitution (Article)',
		detail: 'U.S. Const. art. I, § 8, cl. 3.',
		ref: 'R 11 / B11',
		template: () => 'U.S. Const. art. ${Article}, § ${Section}, cl. ${Clause}.',
	},
	{
		id: 'us-const-amend',
		group: 'Constitutions & Statutes',
		label: 'U.S. Constitution (Amendment)',
		detail: 'U.S. Const. amend. XIV, § 1.',
		ref: 'R 11 / B11',
		template: () => 'U.S. Const. amend. ${Amendment}, § ${Section}.',
	},
	{
		id: 'usc',
		group: 'Constitutions & Statutes',
		label: 'Federal statute (U.S.C.)',
		detail: '42 U.S.C. § 1983.',
		ref: 'R 12.3 / B12.1.1',
		template: () => '${Title} U.S.C. § ${Section}.',
	},
	{
		id: 'state-statute',
		group: 'Constitutions & Statutes',
		label: 'State statute',
		detail: 'Cal. Civ. Code § 1542 (West 2020).',
		ref: 'R 12.3 / T1',
		template: () => '${State Code} § ${Section} (${Publisher Year}).',
	},

	// Regulations & Rules
	{
		id: 'frcp',
		group: 'Regulations & Rules',
		label: 'Federal Rule (Civ. P. / Evid. / App. P.)',
		detail: 'Fed. R. Civ. P. 12(b)(6).',
		ref: 'R 12.9.3 / B12.1.3',
		template: () => 'Fed. R. ${Civ. P.} ${Rule}.',
	},
	{
		id: 'cfr',
		group: 'Regulations & Rules',
		label: 'Federal regulation (C.F.R.)',
		detail: '17 C.F.R. § 240.10b-5 (2023).',
		ref: 'R 14.2 / B14',
		template: () => '${Title} C.F.R. § ${Section} (${Year}).',
	},
	{
		id: 'fed-reg',
		group: 'Regulations & Rules',
		label: 'Federal Register',
		detail: '88 Fed. Reg. 12,345 (Feb. 28, 2023).',
		ref: 'R 14.2',
		template: () => '${Vol} Fed. Reg. ${Page} (${Month Day, Year}).',
	},

	// Secondary Sources
	{
		id: 'law-review',
		group: 'Secondary Sources',
		label: 'Law review article',
		detail: 'Samuel D. Warren & Louis D. Brandeis, *The Right to Privacy*, 4 Harv. L. Rev. 193, 195 (1890).',
		ref: 'R 16.4 / B16',
		template: () => '${Author}, *${Article Title}*, ${Vol} ${Journal Abbr.} ${Start Page}, ${Pinpoint} (${Year}).',
	},
	{
		id: 'book',
		group: 'Secondary Sources',
		label: 'Book / Treatise',
		detail: 'Erwin Chemerinsky, Constitutional Law: Principles and Policies 542 (6th ed. 2019).',
		ref: 'R 15 / B15',
		template: () => '${Author}, ${Book Title} ${Pinpoint} (${Edition} ed. ${Year}).',
	},
	{
		id: 'restatement',
		group: 'Secondary Sources',
		label: 'Restatement',
		detail: 'Restatement (Third) of Torts: Liab. for Physical & Emotional Harm § 7 (Am. L. Inst. 2010).',
		ref: 'R 12.9.4',
		template: () => 'Restatement (${Third}) of ${Subject} § ${Section} (Am. L. Inst. ${Year}).',
	},
	{
		id: 'internet',
		group: 'Secondary Sources',
		label: 'Internet source',
		detail: 'Author, *Title*, Site Name (Jan. 15, 2024), https://example.com.',
		ref: 'R 18.2.2 / B18',
		template: () => '${Author}, *${Title}*, ${Website} (${Month Day, Year}), ${URL}.',
	},

	// Court & Legislative
	{
		id: 'court-doc',
		group: 'Court & Legislative',
		label: 'Court filing / record (Bluepages B17)',
		detail: 'Compl. ¶ 12.',
		ref: 'B17',
		template: () => '${Document Abbr.} ${¶ / at Page}.',
	},
	{
		id: 'leg-report',
		group: 'Court & Legislative',
		label: 'Congressional report',
		detail: 'H.R. Rep. No. 115-466, at 212 (2017) (Conf. Rep.).',
		ref: 'R 13.4',
		template: () => '${H.R. / S.} Rep. No. ${Cong-Num}, at ${Page} (${Year}).',
	},

	// Short Forms
	{
		id: 'id-short',
		group: 'Short Forms',
		label: 'Id. (immediately preceding authority)',
		detail: '*Id.* at 495.',
		ref: 'R 4.1 / B4',
		template: () => '*Id.* at ${Page}.',
	},
	{
		id: 'case-short',
		group: 'Short Forms',
		label: 'Short-form case citation',
		detail: '*Brown*, 347 U.S. at 495.',
		ref: 'R 10.9 / B10.2',
		template: () => '*${Short Party}*, ${Vol} ${Reporter} at ${Page}.',
	},
	{
		id: 'supra-short',
		group: 'Short Forms',
		label: 'Supra (secondary authorities only)',
		detail: 'Chemerinsky, *supra* note 4, at 545.',
		ref: 'R 4.2 / B4',
		template: () => '${Author Last Name}, *supra* note ${Note #}, at ${Page}.',
	},
];
