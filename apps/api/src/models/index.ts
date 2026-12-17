import { AuditLog } from './auditLog.js';
import { Counter } from './counter.js';
import { Department } from './department.js';
import { HabitNudge } from './habitNudge.js';
import { MenuImage } from './menuImage.js';
import { Migration } from './migration.js';
import { Notification } from './notification.js';
import { Permission } from './permission.js';
import { PushSubscription } from './pushSubscription.js';
import { RealtimeTicket } from './realtimeTicket.js';
import { Role } from './role.js';
import { Session } from './session.js';
import { Setting } from './setting.js';
import { TeaItem } from './teaItem.js';
import { TeaRequest } from './teaRequest.js';
import { User } from './user.js';

export { AuditLog, Counter, Department, HabitNudge, MenuImage, Migration, Notification, Permission, PushSubscription, RealtimeTicket, Role, Session, Setting, TeaItem, TeaRequest, User };
export { nextSequence } from './counter.js';
export { GLOBAL_SETTINGS_ID } from './setting.js';
export { CASE_INSENSITIVE } from './common.js';

/** Every model, for index creation in migrations and test clean-up. */
export const allModels = [
  User,
  Role,
  Permission,
  Department,
  TeaItem,
  MenuImage,
  TeaRequest,
  Notification,
  HabitNudge,
  PushSubscription,
  RealtimeTicket,
  AuditLog,
  Session,
  Setting,
  Counter,
  Migration,
] as const;
