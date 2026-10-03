import {
  IsIn,
  IsInt,
  IsMongoId,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';



export class AvatarUploadDto {
  @IsString() @Length(1, 120) fileName!: string;
  @IsIn(['image/jpeg', 'image/png', 'image/webp']) contentType!:
    'image/jpeg' | 'image/png' | 'image/webp';
  @IsInt() @Min(1) @Max(5 * 1024 * 1024) sizeBytes!: number;
}

export class AvatarConfirmDto {
  @IsMongoId() uploadId!: string;
}
