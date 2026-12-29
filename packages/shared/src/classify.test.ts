import { describe, expect, it } from 'vitest';
import { classifyTitle } from './classify.js';

const inScope: Array<[string, string, string]> = [
  // [title, family, level]
  ['Product Manager', 'pm', 'pm'],
  ['Senior Product Manager, Payments', 'pm', 'senior'],
  ['Sr. Product Manager - Growth', 'pm', 'senior'],
  ['Senior Product Manager, Sales Platform', 'pm', 'senior'],
  ['Product Manager, Marketing Technology', 'pm', 'pm'],
  ['Product Manager, Data Science Platform', 'pm', 'pm'],
  ['Staff Product Manager', 'pm', 'lead_principal_staff'],
  ['Principal Product Manager, AI', 'pm', 'lead_principal_staff'],
  ['Lead Product Manager', 'pm', 'lead_principal_staff'],
  ['Group Product Manager', 'pm', 'group_manager'],
  ['Manager, Product Management', 'pm', 'group_manager'],
  ['Director of Product Management', 'pm', 'director'],
  ['Director, Product', 'pm', 'director'],
  ['Product Director, Consumer', 'pm', 'director'],
  ['Senior Director, Product Management', 'pm', 'senior_director'],
  ['Sr. Director of Product', 'pm', 'senior_director'],
  ['VP, Product', 'leadership', 'vp'],
  ['Vice President of Product Management', 'leadership', 'vp'],
  ['SVP Product', 'leadership', 'vp'],
  ['Head of Product', 'leadership', 'head_cpo'],
  ['Chief Product Officer', 'leadership', 'head_cpo'],
  ['Associate Product Manager', 'pm', 'apm'],
  ['APM - Rotational Program', 'pm', 'apm'],
  ['Technical Product Manager', 'tpm', 'pm'],
  ['Senior Technical Product Manager, Identity', 'tpm', 'senior'],
  ['Product Owner', 'po', 'pm'],
  ['Senior Product Owner, Digital', 'po', 'senior'],
  ['Product Lead, Checkout', 'pm', 'lead_principal_staff'],
  ['General Manager, Product - Enterprise', 'leadership', 'pm'],
];

const outOfScope: Array<[string, string]> = [
  ['Product Marketing Manager', 'product marketing'],
  ['Director, Product Marketing', 'product marketing'],
  ['Technical Program Manager', 'program management'],
  ['Senior Program Manager', 'program management'],
  ['Project Manager, Product Launches', 'project management'],
  ['Product Designer', 'product design'],
  ['VP, Product Design', 'product design'],
  ['Product Analyst', 'analytics'],
  ['Product Engineer', 'engineering'],
  ['Senior Software Engineer, Product', 'engineering'],
  ['Product Specialist', 'product specialist'],
  ['Product Operations Manager', 'product operations'],
  ['Product Management Intern', 'internship'],
  ['Account Executive', 'no product-management phrase'],
  ['Data Scientist', 'no product-management phrase'],
  ['', 'empty title'],
];

describe('classifyTitle', () => {
  it.each(inScope)('%s → %s / %s', (title, family, level) => {
    const r = classifyTitle(title);
    expect(r).toMatchObject({ inScope: true, family, level });
  });

  it.each(outOfScope)('%s is out of scope (%s)', (title) => {
    expect(classifyTitle(title).inScope).toBe(false);
  });

  it('reports the exclusion when a PM-like phrase is overridden', () => {
    expect(classifyTitle('Director, Product Marketing')).toEqual({
      inScope: false,
      reason: 'product marketing',
    });
    expect(classifyTitle('Product Management Intern')).toEqual({
      inScope: false,
      reason: 'internship',
    });
  });
});

describe('titles that used to be misread', () => {
  it.each([
    ['Sr PM, Growth', 'senior'],
    ['Group PM', 'group_manager'],
    ['GPM, Ads', 'group_manager'],
    ['Principal PM Technical', 'lead_principal_staff'],
    ['Manager of Product Management', 'group_manager'],
    ['Assistant Vice President, Product Manager', 'pm'],
    ['Head of Product, Design Systems', 'head_cpo'],
    ['VP of Engineering and Product', 'vp'],
  ])('%s is %s', (title, level) => {
    expect(classifyTitle(title)).toMatchObject({ inScope: true, level });
  });

  it.each([
    'Head of Product Design',
    'Head of Product Operations',
    'Director, Product Security',
    'Director of Engineering, Product',
    'Executive Assistant to the Chief Product Officer',
    'Chief of Staff to the CPO',
    'Senior PM, Construction',
  ])('%s is out of scope', (title) => {
    expect(classifyTitle(title).inScope).toBe(false);
  });
});

describe('titles from real postings', () => {
  it.each([
    // Bank officer grades are not seniority
    ['Product Manager - Card Payments - Vice President', 'senior'],
    ['Senior Associate, Product Manager', 'pm'],
    ['Vice President, Product Management', 'vp'],
    ['Director, AI Products', 'director'],
    ['Head of Credit Products', 'head_cpo'],
    ['Product Senior Director', 'senior_director'],
    ['Product GM, Spend', 'pm'],
  ])('%s is %s', (title, level) => {
    expect(classifyTitle(title)).toMatchObject({ inScope: true, level });
  });

  it.each([
    'Vice President, Deputy General Counsel, Product',
    'Head of Product and Solutions Marketing',
    'Head of Product Partnerships',
    'Director, Product Communications',
    'Strategic Finance Lead, Product & Engineering',
    'Vice President - Product Delivery Lead',
    'Senior Director, Compliance (Product & Fintech)',
    'Senior Director of Design, Emerging Products',
  ])('%s is out of scope', (title) => {
    expect(classifyTitle(title).inScope).toBe(false);
  });
});
