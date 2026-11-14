import { IsEmail, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';



export class RegisterDto {
  @IsString() @Length(2, 80) displayName!: string;
  @IsEmail() email!: string;
  @IsString() @Length(10, 128) password!: string;
  @IsIn(['student', 'tutor']) requestedRole!: 'student' | 'tutor';
  @IsIn(DIFFICULTIES) skillLevel!: Level;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 128) password!: string;
}

export class EmailDto {
  @IsEmail() email!: string;
}

export class VerifyEmailDto {
  @IsString() @Length(1, 4096) token!: string;
}

export class ResetPasswordDto {
  @IsString() @Length(1, 4096) token!: string;
  @IsString() @Length(10, 128) password!: string;
}

export class GoogleStartDto {
  @IsOptional()
  @IsIn(['student', 'tutor'])
  requestedRole?: 'student' | 'tutor';

  @IsOptional() @IsIn(DIFFICULTIES) skillLevel?: Level;
}
