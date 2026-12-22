import { Template } from '../models/Template.js';

export const DEFAULT_TEMPLATES = [
  {
    name: 'Full-Stack Developer',
    category: 'Full-Stack',
    defaultRole: 'Full-Stack Developer',
    isPredefined: true,
    isDefault: true,
    subject: 'Application for {{role}} at {{company}} — {{senderName}}',
    body: `Hi {{name}},

I'm reaching out to express my interest in the {{role}} opportunity at {{company}}. I build reliable, responsive web applications end-to-end using React, TypeScript, Vite, Node.js, Express.js, and MongoDB.

{{customNote}}

I've attached my resume for your review. You can also explore my work here:
• Portfolio: {{portfolio}}
• GitHub: {{github}}
• LinkedIn: {{linkedin}}

I'd love the chance to connect and share how I can contribute to your team.

Best regards,
{{senderName}}
{{phone}}`,
  },
  {
    name: 'Backend Developer (Node.js)',
    category: 'Backend',
    defaultRole: 'Backend Developer',
    isPredefined: true,
    isDefault: false,
    subject: '{{role}} Application | Node.js, Express & MongoDB — {{senderName}}',
    body: `Hi {{name}},

I hope you're doing well. I'm writing to apply for the {{role}} role at {{company}}.

My core strengths include designing REST APIs, database modeling with MongoDB/Mongoose, authentication & security best practices, and writing clean, maintainable Node.js + Express.js services.

{{customNote}}

My resume is attached below. Feel free to check out my recent projects:
• GitHub: {{github}}
• LinkedIn: {{linkedin}}
• Portfolio: {{portfolio}}

Thank you for your time and consideration — I look forward to hearing from you.

Warm regards,
{{senderName}}
{{phone}}`,
  },
  {
    name: 'Frontend Developer (React / TS)',
    category: 'Frontend',
    defaultRole: 'Frontend Developer',
    isPredefined: true,
    isDefault: false,
    subject: 'Application: {{role}} at {{company}} — {{senderName}}',
    body: `Hi {{name}},

I'm excited to apply for the {{role}} position at {{company}}. I specialize in building fast, mobile-first, accessible interfaces using React, TypeScript, Vite, and modern CSS.

{{customNote}}

I've attached my resume and included links to my work below:
• Portfolio: {{portfolio}}
• GitHub: {{github}}
• LinkedIn: {{linkedin}}

Would love to discuss how my skills align with what your team is building.

Best,
{{senderName}}
{{phone}}`,
  },
  {
    name: 'SDE Intern / Fresher',
    category: 'Internship',
    defaultRole: 'Software Engineering Intern',
    isPredefined: true,
    isDefault: false,
    subject: '{{role}} Application — {{senderName}}',
    body: `Hi {{name}},

I'm a motivated developer looking to contribute as a {{role}} at {{company}}. I have hands-on project experience with React, TypeScript, Node.js, Express.js, and MongoDB, and I'm eager to learn quickly and ship real features with a strong engineering team.

{{customNote}}

I've attached my resume for your consideration:
• GitHub: {{github}}
• Portfolio: {{portfolio}}
• LinkedIn: {{linkedin}}

Thank you for considering my application. I'd be glad to complete a quick task or chat anytime!

Best regards,
{{senderName}}
{{phone}}`,
  },
  {
    name: 'Cold Outreach / Referral',
    category: 'Referral',
    defaultRole: 'Software Engineer',
    isPredefined: true,
    isDefault: false,
    subject: 'Quick question about {{role}} openings at {{company}}',
    body: `Hi {{name}},

Hope your week is going great! I've been following {{company}} and would love to apply for a {{role}} role with your team.

I work across React, TypeScript, Node.js, Express, and MongoDB, and enjoy turning ideas into clean, scalable products. {{customNote}}

If you think my profile could be a good fit, I'd truly appreciate a referral or a quick pointer to the right hiring contact. I've attached my resume and links below:
• LinkedIn: {{linkedin}}
• GitHub: {{github}}
• Portfolio: {{portfolio}}

No worries at all if you're busy — thanks so much for your time!

Best,
{{senderName}}
{{phone}}`,
  },
  {
    name: 'Application Follow-Up',
    category: 'Follow-Up',
    defaultRole: 'Software Developer',
    isPredefined: true,
    isDefault: false,
    subject: 'Following up: {{role}} application at {{company}} — {{senderName}}',
    body: `Hi {{name}},

I wanted to briefly follow up on my application for the {{role}} role at {{company}}. I'm still very excited about the opportunity and would love to share more about my recent projects with React, TypeScript, Node.js, and MongoDB.

{{customNote}}

I've re-attached my resume for convenience. Please let me know if there's any additional information I can provide!

Best regards,
{{senderName}}
{{phone}}
{{linkedin}}`,
  },
];

export async function seedDefaultTemplates() {
  const count = await Template.countDocuments();
  if (count === 0) {
    await Template.insertMany(DEFAULT_TEMPLATES);
    console.log(`Seeded ${DEFAULT_TEMPLATES.length} predefined job application templates.`);
  }
}
