import type { RequestHandler } from 'express';
import type jwt from 'jsonwebtoken';
import type { Pool as PgPool } from 'pg';
import { getEnv } from './config/env.js';
import { AuthController } from './controllers/auth.controller.js';
import { BookingController } from './controllers/booking.controller.js';
import { EventController } from './controllers/event.controller.js';
import { HealthController } from './controllers/health.controller.js';
import { NotificationController } from './controllers/notification.controller.js';
import { PaymentController } from './controllers/payment.controller.js';
import { TicketController } from './controllers/ticket.controller.js';
import { VenueController } from './controllers/venue.controller.js';
import { getPool, pingDatabase } from './db/pool.js';
import type {
  IBookingRepository,
  IClock,
  IEventRepository,
  IGoogleTokenVerifier,
  IHealthChecker,
  IPasswordHasher,
  ITokenService,
  IUserRepository,
  IVenueRepository,
} from './domain/ports.js';
import { createAuthenticate, createOptionalAuthenticate } from './middleware/authenticate.js';
import { createRateLimiter } from './middleware/rate-limiter.js';
import { createRequestLogger } from './middleware/request-logger.js';
import { PgBookingRepository } from './repositories/pg-booking.repository.js';
import { PgEventRepository } from './repositories/pg-event.repository.js';
import { PgNotificationRepository } from './repositories/pg-notification.repository.js';
import { PgPaymentRepository } from './repositories/pg-payment.repository.js';
import { PgTicketRepository } from './repositories/pg-ticket.repository.js';
import { PgUserRepository } from './repositories/pg-user.repository.js';
import { PgVenueRepository } from './repositories/pg-venue.repository.js';
import { AuthService } from './services/auth.service.js';
import { BookingService } from './services/booking.service.js';
import { NodemailerEmailService, type IEmailService } from './services/email.service.js';
import { EventService } from './services/event.service.js';
import { GoogleOAuthTokenVerifier } from './services/google-auth.adapter.js';
import { NotificationService } from './services/notification.service.js';
import { PaymentService } from './services/payment.service.js';
import { RazorpayPaymentGateway, type IPaymentGateway } from './services/razorpay.gateway.js';
import { TicketService } from './services/ticket.service.js';
import { VenueService } from './services/venue.service.js';
import { BcryptPasswordHasher, JwtTokenService } from './services/security.adapters.js';
import { AppMetrics } from './telemetry/metrics.js';

export interface AppContainer {
  pool: PgPool;
  corsOrigins: string[];
  clock: IClock;
  healthChecker: IHealthChecker;
  userRepository: IUserRepository;
  eventRepository: IEventRepository;
  bookingRepository: IBookingRepository;
  passwordHasher: IPasswordHasher;
  tokenService: ITokenService;
  authService: AuthService;
  eventService: EventService;
  bookingService: BookingService;
  healthController: HealthController;
  authController: AuthController;
  eventController: EventController;
  bookingController: BookingController;
  paymentController: PaymentController;
  ticketController: TicketController;
  venueController: VenueController;
  notificationController: NotificationController;
  venueRepository: IVenueRepository;
  venueService: VenueService;
  paymentService: PaymentService;
  ticketService: TicketService;
  notificationService: NotificationService;
  emailService: IEmailService;
  paymentGateway: IPaymentGateway;
  authenticate: RequestHandler;
  optionalAuthenticate: RequestHandler;
  metrics: AppMetrics;
  requestLogger: RequestHandler;
  authRateLimiter: RequestHandler;
}

export interface ContainerOverrides {
  pool?: PgPool;
  corsOrigins?: string[];
  clock?: IClock;
  healthChecker?: IHealthChecker;
  userRepository?: IUserRepository;
  eventRepository?: IEventRepository;
  bookingRepository?: IBookingRepository;
  venueRepository?: IVenueRepository;
  passwordHasher?: IPasswordHasher;
  tokenService?: ITokenService;
  googleTokenVerifier?: IGoogleTokenVerifier;
  paymentGateway?: IPaymentGateway;
  emailService?: IEmailService;
  authRateLimitMax?: number;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const env = getEnv();
  const pool = overrides.pool ?? getPool();
  const corsOrigins = overrides.corsOrigins ?? env.CORS_ORIGINS;
  const clock: IClock = overrides.clock ?? { now: () => new Date() };
  const healthChecker: IHealthChecker = overrides.healthChecker ?? {
    isDatabaseReady: () => pingDatabase(pool),
  };

  const userRepository = overrides.userRepository ?? new PgUserRepository(pool);
  const eventRepository = overrides.eventRepository ?? new PgEventRepository(pool);
  const bookingRepository = overrides.bookingRepository ?? new PgBookingRepository(pool);
  const venueRepository = overrides.venueRepository ?? new PgVenueRepository(pool);
  const passwordHasher = overrides.passwordHasher ?? new BcryptPasswordHasher(10);
  const tokenService =
    overrides.tokenService ??
    new JwtTokenService(env.JWT_SECRET, env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn']);
  const googleTokenVerifier =
    overrides.googleTokenVerifier ?? new GoogleOAuthTokenVerifier(env.GOOGLE_CLIENT_ID);

  const authService = new AuthService(
    userRepository,
    passwordHasher,
    tokenService,
    googleTokenVerifier,
  );
  const eventService = new EventService(eventRepository, clock);
  const emailService: IEmailService =
    overrides.emailService ??
    new NodemailerEmailService({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from: env.SMTP_FROM,
      appBaseUrl: env.APP_BASE_URL,
    });
  const ticketRepository = new PgTicketRepository(pool);
  const notificationRepository = new PgNotificationRepository(pool);
  const notificationService = new NotificationService(
    notificationRepository,
    emailService,
    ticketRepository,
    env.APP_BASE_URL,
  );
  const ticketService = new TicketService(
    ticketRepository,
    env.QR_SECRET ?? env.JWT_SECRET,
    emailService,
  );
  const bookingService = new BookingService(
    bookingRepository,
    clock,
    ticketService,
    notificationService,
  );
  const venueService = new VenueService(venueRepository);
  const paymentRepository = new PgPaymentRepository(pool);
  const paymentGateway: IPaymentGateway =
    overrides.paymentGateway ??
    new RazorpayPaymentGateway({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    });
  const paymentService = new PaymentService(
    paymentRepository,
    paymentGateway,
    ticketService,
    notificationService,
  );

  const metrics = new AppMetrics();
  const healthController = new HealthController(healthChecker, {
    metrics,
    getPoolStats: () => ({
      totalCount: pool.totalCount,
      idleCount: pool.idleCount,
      waitingCount: pool.waitingCount,
    }),
  });
  const authController = new AuthController(authService);
  const eventController = new EventController(eventService);
  const bookingController = new BookingController(bookingService, metrics);
  const paymentController = new PaymentController(paymentService);
  const ticketController = new TicketController(ticketService);
  const venueController = new VenueController(venueService);
  const notificationController = new NotificationController(notificationService);
  const authenticate = createAuthenticate(tokenService);
  const optionalAuthenticate = createOptionalAuthenticate(tokenService);
  const requestLogger = createRequestLogger({ metrics });
  const authRateLimiter = createRateLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    maxRequests: overrides.authRateLimitMax ?? env.AUTH_RATE_LIMIT_MAX,
  });

  return {
    pool,
    corsOrigins,
    clock,
    healthChecker,
    userRepository,
    eventRepository,
    bookingRepository,
    venueRepository,
    passwordHasher,
    tokenService,
    authService,
    eventService,
    bookingService,
    venueService,
    healthController,
    authController,
    eventController,
    bookingController,
    paymentController,
    ticketController,
    venueController,
    notificationController,
    paymentService,
    ticketService,
    notificationService,
    emailService,
    paymentGateway,
    authenticate,
    optionalAuthenticate,
    metrics,
    requestLogger,
    authRateLimiter,
  };
}
