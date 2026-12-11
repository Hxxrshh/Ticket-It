import type { RequestHandler } from 'express';
import type { AuthService } from '../services/auth.service.js';
import type { LoginInput, RegisterInput } from '../validators/auth.schemas.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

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
}
