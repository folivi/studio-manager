import { publishEvent } from '../../config/messaging';

export const CLASS_TEMPLATES_STREAM = 'class_templates';
export const CLASS_TEMPLATES_TOPIC = 'events';

export type ClassTemplateEventType =
  | 'class_templates.created'
  | 'class_templates.updated'
  | 'class_templates.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishClassTemplateEvent(
  type: ClassTemplateEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(CLASS_TEMPLATES_STREAM, CLASS_TEMPLATES_TOPIC, type, payload);
}
