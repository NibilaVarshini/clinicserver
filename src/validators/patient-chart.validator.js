'use strict';

const { Joi, id, phone, isoDate, pastOrToday } = require('./common.validator');
const { stringList } = require('./patient.validator');

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------

const patientIdParams = Joi.object({ patientId: id.required() });
const reevaluationParams = Joi.object({ patientId: id.required(), reevaluationId: id.required() });
const followUpParams = Joi.object({ patientId: id.required(), followUpId: id.required() });
const noteParams = Joi.object({ patientId: id.required(), noteId: id.required() });
const documentParams = Joi.object({ patientId: id.required(), documentId: id.required() });

// ---------------------------------------------------------------------------
// Assessment (patient_assessments.data)
// ---------------------------------------------------------------------------

/** Day limits of a treatment plan. Must match the app. */
const GOAL_TYPES = Object.freeze(['short', 'long']);
const MAX_TREATMENT_DAY = Object.freeze({ short: 10, long: 30 });

const text = Joi.string().trim().max(2000).allow('', null);

/** At most one decimal place, so 72.5 is fine and 72.55 is an error, not silently rounded. */
const oneDecimal = (schema) =>
  schema.custom((value, helpers) =>
    Number(value.toFixed(1)) === value ? value : helpers.message('{{#label}} must have at most 1 decimal place')
  );

/**
 * Every object rejects unknown keys (unlike the rest of the API, which strips
 * them), so a typo in the app is a 422 instead of silently disappearing.
 */
const strictObject = (keys) => Joi.object(keys).unknown(false);

/** Text-only sections: every key is a text field. */
const textSection = (keys) => strictObject(Object.fromEntries(keys.map((k) => [k, text])));

const SECTION_KEYS = Object.freeze({
  pain: ['site', 'onset', 'character', 'radiating', 'associated', 'pattern', 'factors'],
  history: ['present', 'past', 'diet', 'appetite', 'sleep', 'bowel', 'others', 'social', 'family'],
  observation: [
    'conscious',
    'build',
    'ambulation',
    'aids',
    'swelling',
    'effusion',
    'edema',
    'skin',
    'muscle',
    'tendon',
    'alignment',
    'limb_length',
    'gait',
    'posture',
  ],
  palpation: [
    'tenderness',
    'crepitus',
    'temperature',
    'edema',
    'skin',
    'bone',
    'muscle',
    'tendon',
    'ligament',
    'capsule',
    'bursa',
  ],
  testing: [
    'rom',
    'end_feel',
    'mmt',
    'ligament',
    'girth',
    'limb_length',
    'posture',
    'gait',
    'neuro',
    'special',
    'investigations',
  ],
});

const pain = strictObject({
  ...Object.fromEntries(SECTION_KEYS.pain.map((k) => [k, text])),
  vas: Joi.number().integer().min(0).max(10).allow(null).description('Visual Analogue Scale, 0-10'),
});

/**
 * `day` is capped by the plan's goal_type, three ancestors up (item -> days
 * array -> treatment), so the error is reported on treatment.days.<i>.day.
 */
const treatmentDay = strictObject({
  day: Joi.number()
    .integer()
    .min(1)
    .required()
    .when('....goal_type', {
      switch: [
        { is: 'short', then: Joi.number().max(MAX_TREATMENT_DAY.short) },
        { is: 'long', then: Joi.number().max(MAX_TREATMENT_DAY.long) },
      ],
    })
    .messages({ 'number.max': '{{#label}} must be at most {{#limit}} for this goal type' }),
  treatment: Joi.string().trim().max(2000).allow('').default(''),
});

/**
 * goal_type is required once there are days. Checked on the object (days
 * already depends on goal_type, so a `when` here would be circular), but
 * reported on treatment.goal_type.
 */
const treatment = strictObject({
  goal_type: Joi.string()
    .valid(...GOAL_TYPES)
    .allow(null),
  short_term_goal: text,
  long_term_goal: text,
  plan: text,
  days: Joi.array()
    .items(treatmentDay)
    .max(MAX_TREATMENT_DAY.long)
    .unique('day')
    .messages({ 'array.unique': 'Day {{#value.day}} appears more than once' }),
})
  .custom((value, helpers) => {
    if (!value.days || !value.days.length || value.goal_type) return value;
    const { state } = helpers;
    return helpers.error('treatment.goalTypeRequired', {}, state.localize([...state.path, 'goal_type'], state.ancestors));
  })
  .messages({
    'treatment.goalTypeRequired': `goal_type is required when days are given (${GOAL_TYPES.join(' or ')})`,
  });

const assessmentFields = {
  mobile_2: phone.allow('', null),
  occupation: text,
  height_cm: oneDecimal(Joi.number().min(30).max(250)).allow(null),
  weight_kg: oneDecimal(Joi.number().min(1).max(400)).allow(null),
  complaints: text,
  pain,
  history: textSection(SECTION_KEYS.history),
  observation: textSection(SECTION_KEYS.observation),
  palpation: textSection(SECTION_KEYS.palpation),
  testing: textSection(SECTION_KEYS.testing),
  diagnosis: text,
  problem_list: text,
  treatment,
};

/**
 * PUT /patients/:patientId/assessment: any subset of the top-level keys.
 * A section object replaces that whole section. stripUnknown is switched off
 * for this schema only, so unknown keys are rejected at every level.
 */
const updateAssessment = strictObject({
  ...assessmentFields,
  expected_version: Joi.number()
    .integer()
    .min(0)
    .description('Optional optimistic lock: the version the client last read'),
})
  .or(...Object.keys(assessmentFields))
  .messages({ 'object.missing': 'Send at least one assessment field to update' })
  .prefs({ stripUnknown: false });

// ---------------------------------------------------------------------------
// Re-evaluations, follow-ups, notes, documents
// ---------------------------------------------------------------------------

const findings = Joi.string().trim().min(1).max(2000);
const optionalText = Joi.string().trim().max(2000).allow('', null);
const painScore = Joi.number().integer().min(0).max(10).allow(null);

const createReevaluation = Joi.object({
  reevaluation_date: pastOrToday.required(),
  findings: findings.required(),
  pain_score: painScore,
  plan: optionalText,
});

const updateReevaluation = Joi.object({
  reevaluation_date: pastOrToday,
  findings,
  pain_score: painScore,
  plan: optionalText,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

/** next_follow_up_date >= follow_up_date is checked in the service (on update, against the stored values). */
const createFollowUp = Joi.object({
  follow_up_date: isoDate.required(),
  findings: findings.required(),
  next_follow_up_date: isoDate.allow(null),
  remarks: optionalText,
});

const updateFollowUp = Joi.object({
  follow_up_date: isoDate,
  findings,
  next_follow_up_date: isoDate.allow(null),
  remarks: optionalText,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

const createNote = Joi.object({
  text: Joi.string().trim().min(1).max(2000).required(),
  note_date: pastOrToday.description("Defaults to today's clinic date"),
});

/** PUT /patients/:patientId/notes/:noteId. */
const updateNote = Joi.object({
  text: Joi.string().trim().min(1).max(2000),
  note_date: pastOrToday,
})
  .min(1)
  .messages({ 'object.min': 'Send text, note_date or both' });

/** multipart/form-data fields besides `file`. */
const uploadDocument = Joi.object({
  name: Joi.string().trim().min(1).max(150).empty('').default('Medical document'),
});

/** PATCH /patients/:patientId/documents/:documentId. */
const renameDocument = Joi.object({
  name: Joi.string().trim().min(1).max(150).required(),
});

/** PATCH /patients/:patientId/medical-info. */
const updateMedicalInfo = Joi.object({
  allergies: stringList,
  medical_history: stringList,
})
  .min(1)
  .messages({ 'object.min': 'Send allergies, medical_history or both' });

module.exports = {
  GOAL_TYPES,
  MAX_TREATMENT_DAY,
  SECTION_KEYS,
  patientIdParams,
  reevaluationParams,
  followUpParams,
  noteParams,
  documentParams,
  updateAssessment,
  createReevaluation,
  updateReevaluation,
  createFollowUp,
  updateFollowUp,
  createNote,
  updateNote,
  uploadDocument,
  renameDocument,
  updateMedicalInfo,
};
