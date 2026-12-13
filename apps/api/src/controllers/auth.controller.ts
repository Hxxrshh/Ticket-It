import type { RequestHandler } from 'express';
import type { AuthService } from '../services/auth.service.js';
import type { GoogleLoginInput, LoginInput, RegisterInput } from '../validators/auth.schemas.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  config: RequestHandler = async (_req, res) => {
    res.status(200).json(this.authService.getAuthConfig());
  };

  register: RequestHandler = async (req, res) => {
    const body = (req.validated?.body ?? req.body) as RegisterInput;
    const result = await this.authService.register(body);
    res.status(201).json(result);
  };

  login: RequestHandler = async (req, res) => {
    const body = (req.validated?.body ?? req.body) as LoginInput;
    const result = await this.authService.login(body);
    res.status(200).json(result);
  };

  googleLogin: RequestHandler = async (req, res) => {
    const body = (req.validated?.body ?? req.body) as GoogleLoginInput;
    const result = await this.authService.loginWithGoogle(body);
    res.status(200).json(result);
  };
}
